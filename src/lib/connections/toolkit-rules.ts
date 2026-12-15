import type { ToolkitAuthKind } from "./types";

/*
 * How a catalogue entry is shown, decided from Composio's data alone.
 * Client-safe (pure).
 */

/**
 * Schemes Composio's hosted connect page handles without any setup on our
 * side: it asks the user for the key or password, or registers an OAuth
 * client dynamically (`DCR_OAUTH`). Plain `OAUTH2` needs an OAuth app of
 * our own unless Composio manages one; `S2S_OAUTH2` alone is unreliable.
 */
const SELF_SERVE_SCHEMES = new Set([
  "API_KEY",
  "BASIC",
  "BEARER_TOKEN",
  "DCR_OAUTH",
]);

export function authKindOf(toolkit: {
  noAuth: boolean;
  authSchemes: readonly string[];
  managedAuthSchemes: readonly string[];
}): ToolkitAuthKind {
  if (toolkit.noAuth) {
    return "none";
  }
  if (toolkit.managedAuthSchemes.length > 0) {
    return "managed";
  }
  if (toolkit.authSchemes.some((scheme) => SELF_SERVE_SCHEMES.has(scheme))) {
    return "credentials";
  }
  return "unavailable";
}

const LOGO_HOST = "logos.composio.dev";

/**
 * The logo URL when it is on Composio's logo host over https, else null.
 * Only that host is allowed in the CSP's `img-src`; a logo anywhere else
 * would let a catalogue entry make every visitor's browser call a third
 * party, so the UI draws initials instead.
 */
export function logoUrlOf(value: string | null | undefined): string | null {
  if (!value) {
    return null;
  }
  let url: URL;
  try {
    url = new URL(value);
  } catch {
    return null;
  }
  if (
    url.protocol !== "https:" ||
    url.hostname !== LOGO_HOST ||
    url.port !== "" ||
    url.username !== "" ||
    url.password !== ""
  ) {
    return null;
  }
  return url.href;
}

/**
 * The provider's own toolkits (`composio`, `composio_*`): tools for
 * agents to reach the provider itself, not apps a user connects, and the
 * provider's name stays out of our UI. Hidden from the catalogue and
 * unknown to `getToolkit`. Third-party apps whose description merely
 * mentions the provider are not matched. The same pattern runs in SQL
 * (`~*`), so keep it to syntax JavaScript and Postgres share.
 */
export const PROVIDER_TOOLKIT_PATTERN = /^composio(_|$)/i;

export function isProviderToolkit(slug: string): boolean {
  return PROVIDER_TOOLKIT_PATTERN.test(slug);
}
