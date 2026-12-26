import "server-only";
import {
  type AuthProvider,
  auth,
  type DpopKeyPair,
  DpopSession,
  generateDpopKeyPair,
  type OAuthClientProvider,
  type OAuthDiscoveryState,
  type StoredOAuthClientInformation,
  type StoredOAuthTokens,
} from "@modelcontextprotocol/client";
import { siteConfig } from "@/config/site";
import { appOrigin } from "@/lib/auth/route";
import { isTestOrigin, mcpCallbackUrl, mcpClientMetadataUrl } from "./config";
import { McpClientNeededError, McpError, McpSignInError } from "./errors";
import { createGuardedFetch, type McpFetch } from "./guarded-fetch";
import { MAX_MCP_AUTH_RESPONSE_BYTES, MCP_TIMEOUTS } from "./limits";
import { signsInAtHome } from "./sign-in-page";
import type { McpAuthMode } from "./types";

/*
 * OAuth at a user's MCP server, with the official SDK doing the protocol:
 * protected resource metadata, authorization server metadata (both kinds),
 * PKCE, resource indicators, issuer checks (RFC 9207), client credentials
 * bound to their issuer. This file decides what it may do and when.
 *
 * - Every request of it goes through the guarded fetch: an address in a
 *   server's metadata is as untrusted as one a user typed. It never carries
 *   the user's custom headers: those are for the MCP server alone.
 * - Our client: the user's own id if they typed one, else our metadata
 *   document's address, else dynamic registration.
 * - An authorization server that does not say it supports PKCE is refused,
 *   as the specification demands.
 * - DPoP (RFC 9449) when the authorization server offers it: the token is
 *   then worthless without the key, which is sealed beside it.
 */

type UnauthorizedContext = Parameters<
  NonNullable<AuthProvider["onUnauthorized"]>
>[0];

/** What we keep per server, sealed. */
export interface StoredOAuth {
  client?: StoredOAuthClientInformation;
  tokens?: StoredOAuthTokens;
  discovery?: OAuthDiscoveryState;
  /** Where the server's last refusal said its metadata is. */
  resourceMetadataUrl?: string;
  /** The DPoP key pair, as JWKs. */
  dpop?: { privateKey: JsonWebKey; publicKey: JsonWebKey; thumbprint: string };
}

/** What a sign-in needs again when the browser comes back, sealed. */
export interface PendingSignIn {
  verifier: string;
  oauth: StoredOAuth;
  /** What it asked for. */
  scope: string | null;
}

export interface OAuthSettings {
  serverUrl: string;
  mode: McpAuthMode;
  /** The client the user registered at the authorization server. */
  clientId: string | null;
  clientSecret: string | null;
}

const authFetch: McpFetch = createGuardedFetch({
  maxBytes: MAX_MCP_AUTH_RESPONSE_BYTES,
  timeoutMs: MCP_TIMEOUTS.auth,
});

const ALG = "ES256";

async function dpopSession(stored: StoredOAuth): Promise<DpopSession> {
  if (!stored.dpop) {
    const created = await generateDpopKeyPair({ alg: ALG, extractable: true });
    stored.dpop = {
      privateKey: await crypto.subtle.exportKey("jwk", created.privateKey),
      publicKey: await crypto.subtle.exportKey("jwk", created.publicKey),
      thumbprint: created.thumbprint,
    };
  }
  const { privateKey, publicKey, thumbprint } = stored.dpop;
  const algorithm = { name: "ECDSA", namedCurve: "P-256" };
  const { kty, crv, x, y } = publicKey;
  const keyPair: DpopKeyPair = {
    privateKey: await crypto.subtle.importKey(
      "jwk",
      privateKey,
      algorithm,
      false,
      ["sign"],
    ),
    publicKey: await crypto.subtle.importKey(
      "jwk",
      publicKey,
      algorithm,
      true,
      ["verify"],
    ),
    publicJwk: { kty, crv, x, y } as DpopKeyPair["publicJwk"],
    thumbprint,
    alg: ALG,
  };
  return DpopSession.create({ keyPair });
}

/** The metadata of a server we would hand the user's browser to. */
function assertSafeServer(discovery: OAuthDiscoveryState) {
  const metadata = discovery.authorizationServerMetadata;
  const pkce = metadata?.code_challenge_methods_supported;
  if (!(pkce?.includes("S256") && signsInAtHome(metadata))) {
    throw new McpError("sign-in-unsupported", { notRun: true });
  }
}

/**
 * The SDK's provider over `stored`, which it fills in place. `interactive`
 * is the user signing in now; otherwise it may only refresh, and anything
 * that would need the user throws `McpSignInError`.
 */
class ServerOAuth implements OAuthClientProvider {
  readonly stored: StoredOAuth;
  authorizationUrl: URL | null = null;
  /** The authorization server turned the grant or the client down. */
  refused = false;
  verifier: string;
  private readonly settings: OAuthSettings;
  private readonly interactive: { state: string } | null;
  private session: Promise<DpopSession> | null = null;
  /** Its warnings may quote what a server answered. */
  readonly sdkLogger = {};

  constructor(
    settings: OAuthSettings,
    stored: StoredOAuth,
    interactive: { state: string } | null,
    verifier = "",
  ) {
    this.settings = settings;
    this.stored = stored;
    this.interactive = interactive;
    this.verifier = verifier;
  }

  get redirectUrl() {
    return this.settings.mode === "client" ? undefined : mcpCallbackUrl();
  }

  get clientMetadataUrl() {
    return this.settings.mode === "client" ? undefined : mcpClientMetadataUrl();
  }

  get clientMetadata() {
    return this.settings.mode === "client"
      ? {
          client_name: siteConfig.name,
          redirect_uris: [],
          grant_types: ["client_credentials"],
          token_endpoint_auth_method: "client_secret_basic",
        }
      : clientMetadata();
  }

  state() {
    return this.interactive?.state ?? "";
  }

  clientInformation(): StoredOAuthClientInformation | undefined {
    const { clientId, clientSecret, mode } = this.settings;
    const known = this.stored.client;
    if (clientId) {
      return {
        client_id: clientId,
        ...(clientSecret ? { client_secret: clientSecret } : {}),
        // Bound to the authorization server it was first used at: another
        // one never gets the secret.
        ...(known?.client_id === clientId && known.issuer
          ? { issuer: known.issuer }
          : {}),
      };
    }
    if (mode === "client") {
      throw new McpClientNeededError();
    }
    if (!(known || this.interactive)) {
      // Registering is part of signing in, never of a call.
      throw new McpSignInError();
    }
    return known;
  }

  saveClientInformation(client: StoredOAuthClientInformation) {
    if (
      this.settings.clientId &&
      this.stored.client?.issuer &&
      this.stored.client.client_id === this.settings.clientId &&
      client.issuer !== this.stored.client.issuer
    ) {
      throw new McpError("sign-in-failed", { notRun: true });
    }
    // The user's secret stays in its own column.
    const { client_secret: secret, ...rest } = client;
    this.stored.client = {
      ...rest,
      ...(secret && !this.settings.clientId ? { client_secret: secret } : {}),
    } as StoredOAuthClientInformation;
  }

  tokens() {
    // Signing in asks for a new grant, never refreshes the old one.
    return this.interactive ? undefined : this.stored.tokens;
  }

  saveTokens(tokens: StoredOAuthTokens) {
    const before = this.stored.tokens;
    this.stored.tokens = {
      ...tokens,
      // A refresh may leave out what did not change.
      ...(tokens.refresh_token || !before?.refresh_token || this.interactive
        ? {}
        : { refresh_token: before.refresh_token }),
      ...(tokens.scope || !before?.scope ? {} : { scope: before.scope }),
    };
  }

  discoveryState() {
    return this.stored.discovery;
  }

  saveDiscoveryState(discovery: OAuthDiscoveryState) {
    if (this.redirectUrl) {
      assertSafeServer(discovery);
    }
    this.stored.discovery = discovery;
  }

  saveCodeVerifier(verifier: string) {
    this.verifier = verifier;
  }

  codeVerifier() {
    return this.verifier;
  }

  redirectToAuthorization(url: URL) {
    if (!this.interactive) {
      throw new McpSignInError();
    }
    this.authorizationUrl = url;
  }

  invalidateCredentials(what: string) {
    this.refused = true;
    if (what === "all" || what === "tokens") {
      delete this.stored.tokens;
    }
    if (what === "all" || what === "client") {
      delete this.stored.client;
    }
    if (what === "all" || what === "discovery") {
      delete this.stored.discovery;
    }
  }

  prepareTokenRequest(scope?: string) {
    return this.settings.mode === "client"
      ? new URLSearchParams({
          grant_type: "client_credentials",
          ...(scope ? { scope } : {}),
        })
      : undefined;
  }

  dpop() {
    const metadata = this.stored.discovery?.authorizationServerMetadata as
      | { dpop_signing_alg_values_supported?: unknown }
      | undefined;
    const offered = metadata?.dpop_signing_alg_values_supported;
    if (!(Array.isArray(offered) && offered.includes(ALG))) {
      return undefined;
    }
    this.session ??= dpopSession(this.stored);
    return this.session;
  }
}

/** Our client as authorization servers read it, registered or fetched. */
export function clientMetadata() {
  return {
    client_name: siteConfig.name,
    client_uri: appOrigin(),
    redirect_uris: [mcpCallbackUrl()],
    grant_types: ["authorization_code", "refresh_token"],
    response_types: ["code"],
    token_endpoint_auth_method: "none",
    application_type: appOrigin().startsWith("https://") ? "web" : "native",
  };
}

/** What went wrong, as one of ours: an authorization server's words stay out. */
function authError(error: unknown): unknown {
  if (
    error instanceof McpError ||
    error instanceof McpSignInError ||
    error instanceof McpClientNeededError
  ) {
    return error;
  }
  if (
    error instanceof Error &&
    /does not support dynamic client registration/i.test(error.message)
  ) {
    return new McpClientNeededError();
  }
  // The request it was for was turned down, and is not repeated.
  return new McpError("sign-in-failed", { notRun: true });
}

/** Start a sign-in: where to send the browser, and what to keep for later. */
export async function beginSignIn(
  settings: OAuthSettings,
  stored: StoredOAuth,
  { state, scope }: { state: string; scope: string | null },
): Promise<{ url: URL; pending: PendingSignIn }> {
  // Discovered afresh: the server may have moved to another one.
  const { client, dpop, resourceMetadataUrl } = stored;
  const provider = new ServerOAuth(
    settings,
    { ...(client ? { client } : {}), ...(dpop ? { dpop } : {}) },
    { state },
  );
  try {
    await auth(provider, {
      serverUrl: settings.serverUrl,
      fetchFn: authFetch,
      ...(scope ? { scope } : {}),
      ...(resourceMetadataUrl
        ? { resourceMetadataUrl: new URL(resourceMetadataUrl) }
        : {}),
    });
  } catch (error) {
    throw authError(error);
  }
  const url = provider.authorizationUrl;
  if (!(url && (url.protocol === "https:" || isTestOrigin(url)))) {
    throw new McpError("sign-in-failed");
  }
  return {
    url,
    pending: {
      verifier: provider.verifier,
      oauth: provider.stored,
      scope: url.searchParams.get("scope"),
    },
  };
}

/**
 * Finish it with what the browser came back with. The SDK checks `iss`
 * against the recorded issuer before the code leaves for anywhere.
 */
export async function finishSignIn(
  settings: OAuthSettings,
  pending: PendingSignIn,
  answer: { code: string; iss: string | undefined },
): Promise<StoredOAuth> {
  const provider = new ServerOAuth(
    settings,
    pending.oauth,
    { state: "" },
    pending.verifier,
  );
  try {
    await auth(provider, {
      serverUrl: settings.serverUrl,
      authorizationCode: answer.code,
      ...(answer.iss === undefined ? {} : { iss: answer.iss }),
      fetchFn: authFetch,
    });
  } catch (error) {
    throw authError(error);
  }
  const { stored } = provider;
  if (stored.tokens && !stored.tokens.scope && pending.scope) {
    // Left out when it is all that was asked for (RFC 6749, 5.1).
    stored.tokens = { ...stored.tokens, scope: pending.scope };
  }
  return stored;
}

/** Reads and writes one server's sealed OAuth state. */
export interface OAuthStore {
  read(): Promise<{ stored: StoredOAuth; version: string | null }>;
  /**
   * Only over the version that was read. False: the user signed out or in,
   * or changed the client meanwhile, and that stands.
   */
  write(stored: StoredOAuth, version: string | null): Promise<boolean>;
  /**
   * Be the one who refreshes, across processes, for at most `ms`. Resolves
   * to its release; null: someone else is at it.
   */
  lease(ms: number): Promise<(() => Promise<void>) | null>;
}

const LEASE_POLL_MS = 250;

/** Refresh the token, unless someone else did: a refresh token works once. */
async function refresh(
  settings: OAuthSettings,
  store: OAuthStore,
  usedToken: string | undefined,
  context: UnauthorizedContext | null,
): Promise<void> {
  const renewed = async () => {
    const { tokens } = (await store.read()).stored;
    return tokens !== undefined && tokens.access_token !== usedToken;
  };
  const deadline = Date.now() + MCP_TIMEOUTS.refresh;
  for (;;) {
    if (await renewed()) {
      return;
    }
    const release = await store.lease(MCP_TIMEOUTS.refresh + 5000);
    if (release) {
      try {
        // It may have been renewed just before the lease was free.
        if (!(await renewed())) {
          await refreshNow(settings, store, context);
        }
        return;
      } finally {
        await release();
      }
    }
    if (Date.now() > deadline) {
      throw new McpError("timeout", { notRun: true });
    }
    await new Promise((resolve) => setTimeout(resolve, LEASE_POLL_MS));
  }
}

async function refreshNow(
  settings: OAuthSettings,
  store: OAuthStore,
  context: UnauthorizedContext | null,
): Promise<void> {
  const { stored, version } = await store.read();
  const { scope, resourceMetadataUrl } = challengeOf(context);
  const provider = new ServerOAuth(settings, stored, null);
  if (resourceMetadataUrl) {
    stored.resourceMetadataUrl = resourceMetadataUrl.href;
  }
  if (settings.mode === "user" && !stored.tokens?.refresh_token) {
    await store.write(stored, version);
    throw new McpSignInError(scope);
  }
  // The lease ends a little after this does.
  const deadline = AbortSignal.timeout(MCP_TIMEOUTS.refresh);
  // The SDK takes a failed refresh for a lost grant, and would have the user
  // sign in again because the authorization server was down for a moment.
  let down = false;
  try {
    const result = await auth(provider, {
      serverUrl: settings.serverUrl,
      fetchFn: async (input, init) => {
        const signal = init?.signal
          ? AbortSignal.any([init.signal, deadline])
          : deadline;
        try {
          const response = await authFetch(input, { ...init, signal });
          down ||= response.status >= 500 || response.status === 429;
          return response;
        } catch (error) {
          down = true;
          throw error;
        }
      },
      ...(scope ? { scope } : {}),
      ...(resourceMetadataUrl ? { resourceMetadataUrl } : {}),
    });
    if (result !== "AUTHORIZED") {
      throw new McpSignInError(scope);
    }
  } catch (error) {
    throw down && !provider.refused
      ? new McpError("unreachable", { notRun: true })
      : authError(error);
  }
  if (!(await store.write(provider.stored, version))) {
    // Signed out meanwhile (what we just got is dropped), or in again.
    const now = await store.read();
    if (!now.stored.tokens) {
      throw new McpSignInError();
    }
  }
}

/**
 * Tell the authorization server that the tokens are no longer wanted (RFC
 * 7009), where it takes that. Best effort: they are gone from here anyway.
 */
export async function revokeTokens(
  settings: OAuthSettings,
  stored: StoredOAuth,
): Promise<void> {
  const endpoint = (
    stored.discovery?.authorizationServerMetadata as
      | { revocation_endpoint?: unknown }
      | undefined
  )?.revocation_endpoint;
  const token = stored.tokens?.refresh_token ?? stored.tokens?.access_token;
  const clientId = settings.clientId ?? stored.client?.client_id;
  if (!(typeof endpoint === "string" && token && clientId)) {
    return;
  }
  const secret =
    settings.clientSecret ??
    (stored.client as { client_secret?: string } | undefined)?.client_secret;
  await authFetch(endpoint, {
    method: "POST",
    headers: { "Content-Type": "application/x-www-form-urlencoded" },
    body: new URLSearchParams({
      token,
      client_id: clientId,
      ...(secret ? { client_secret: secret } : {}),
    }).toString(),
  }).then(
    (response) => response.body?.cancel(),
    () => undefined,
  );
}

function challengeOf(context: UnauthorizedContext | null) {
  const header = context?.response.headers.get("www-authenticate") ?? "";
  const value = (name: string) =>
    new RegExp(`\\b${name}="([^"]*)"`, "i").exec(header)?.[1];
  const metadata = value("resource_metadata");
  return {
    scope: value("scope") ?? null,
    resourceMetadataUrl:
      metadata && URL.canParse(metadata) ? new URL(metadata) : null,
  };
}

/**
 * The credentials of a call: the stored token, refreshed when the server
 * refuses it. Never starts a sign-in: that needs the user.
 */
export function backgroundAuth(
  settings: OAuthSettings,
  store: OAuthStore,
): { provider: AuthProvider; dpop: OAuthClientProvider } {
  let used: string | undefined;
  const current = async () => {
    const { stored } = await store.read();
    return new ServerOAuth(settings, stored, null);
  };
  const provider: AuthProvider = {
    token: async () => {
      used = (await current()).stored.tokens?.access_token;
      return used;
    },
    onUnauthorized: (context) => refresh(settings, store, used, context),
  };
  // What signs requests with the DPoP key, one session per connection (it
  // remembers the server's nonces).
  let session: DpopSession | undefined;
  const dpop = {
    tokens: async () => (await current()).stored.tokens,
    dpop: async () => {
      // Not known before the first sign-in: only one that exists is kept.
      session ??= await (await current()).dpop();
      return session;
    },
  } as unknown as OAuthClientProvider;
  return { provider, dpop };
}
