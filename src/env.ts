import { createEnv } from "@t3-oss/env-nextjs";
import { z } from "zod";
// Relative, not `@/`: `next.config.ts` loads this file without tsconfig paths.
import { analyticsAppHost } from "./lib/analytics/hosts.ts";
import { SONIOX_REGIONS } from "./lib/dictation/soniox-hosts.ts";

/**
 * The single source of truth for environment variables.
 *
 * - Read env vars through `env`, never `process.env` (enforced by Biome's
 *   `noProcessEnv` rule everywhere except this file).
 * - `server` vars throw if accessed from client code.
 * - `client` vars must be prefixed with `NEXT_PUBLIC_` and are inlined at
 *   build time.
 * - Validation runs when this module is first imported; `next.config.ts`
 *   imports it so a misconfigured deploy fails at build time, not at runtime.
 * - Every variable the project needs is declared here up front (even ones no
 *   code reads yet), so adding a feature never means restarting servers over a
 *   new variable. `.env.example` documents each one.
 *
 * The Workflow SDK reads its own `WORKFLOW_*` variables straight from the
 * process environment; they are documented in `.env.example`, not here.
 */
function isThirtyTwoBytes(base64: string): boolean {
  try {
    return atob(base64).length === 32;
  } catch {
    return false;
  }
}

/**
 * The variables that are required because of another one's value, each with
 * why.
 */
function missingVariables(
  values: Parameters<typeof missingProviderKeys>[0] &
    Parameters<typeof missingAnalytics>[0],
): { key: string; message: string }[] {
  return [
    ...missingProviderKeys(values).map((key) => ({
      key,
      message: "Required unless AI_MOCK=true.",
    })),
    ...missingAnalytics(values).map((key) => ({
      key,
      message: "Required with NEXT_PUBLIC_POSTHOG_KEY.",
    })),
  ];
}

/** What the analytics variables lack, given the ones that are set. */
function missingAnalytics(values: {
  NODE_ENV: string;
  NEXT_PUBLIC_POSTHOG_KEY?: string | undefined;
  NEXT_PUBLIC_POSTHOG_HOST?: string | undefined;
  POSTHOG_APP_HOST?: string | undefined;
  POSTHOG_PERSONAL_API_KEY?: string | undefined;
  POSTHOG_PROJECT_ID?: string | undefined;
}) {
  if (!values.NEXT_PUBLIC_POSTHOG_KEY) {
    return [];
  }
  const host = values.NEXT_PUBLIC_POSTHOG_HOST;
  if (!host) {
    return ["NEXT_PUBLIC_POSTHOG_HOST"];
  }
  if (values.NODE_ENV !== "production") {
    return [];
  }
  // A deleted account must be deletable there too.
  return [
    ...(values.POSTHOG_PERSONAL_API_KEY ? [] : ["POSTHOG_PERSONAL_API_KEY"]),
    ...(values.POSTHOG_PROJECT_ID ? [] : ["POSTHOG_PROJECT_ID"]),
    ...(values.POSTHOG_APP_HOST || analyticsAppHost(host)
      ? []
      : ["POSTHOG_APP_HOST"]),
  ];
}

/** `WORKFLOW_POSTGRES_ENCRYPTION_KEYS`: a JSON list of dated root keys. */
const workflowEncryptionKeysSchema = z
  .string()
  .transform((value, ctx) => {
    try {
      return JSON.parse(value) as unknown;
    } catch {
      ctx.addIssue({ code: "custom", message: "Must be JSON." });
      return z.NEVER;
    }
  })
  .pipe(
    z
      .array(
        z.object({
          id: z.string().min(1),
          from: z.iso.datetime({ offset: true }),
          // 32 random bytes, base64 (`openssl rand -base64 32`); null stores
          // the runs of its window unencrypted.
          key: z
            .base64()
            .refine(isThirtyTwoBytes, "Must be 32 bytes, base64.")
            .nullable(),
        }),
      )
      .min(1),
  )
  // The SDK parses the raw string itself; keep it as given.
  .transform((keys) => JSON.stringify(keys));

/**
 * The provider keys a server without AI_MOCK lacks. The mock model and the
 * fixture web results are never a silent fallback: without the keys the app
 * refuses to start unless someone explicitly opted into AI_MOCK.
 */
function missingProviderKeys(values: {
  AI_MOCK?: boolean;
  ANTHROPIC_API_KEY?: string | undefined;
  TINYFISH_API_KEY?: string | undefined;
}) {
  if (values.AI_MOCK) {
    return [];
  }
  return (["ANTHROPIC_API_KEY", "TINYFISH_API_KEY"] as const).filter(
    (key) => !values[key],
  );
}

export const env = createEnv({
  server: {
    NODE_ENV: z
      .enum(["development", "test", "production"])
      .default("development"),
    /** Serve /storyboard in production builds (always on in development). */
    ENABLE_STORYBOARD: z.stringbool().default(false),

    /** Postgres connection string (`postgres://user:pass@host:port/db`). */
    DATABASE_URL: z.url({ protocol: /^postgres(ql)?$/ }),

    /** Signs Better Auth sessions and tokens. `openssl rand -base64 32`. */
    BETTER_AUTH_SECRET: z.string().min(32),
    /** Public origin Better Auth builds callback and email links from. */
    BETTER_AUTH_URL: z.url(),

    /** S3-compatible object storage (RustFS locally, Cloudflare R2 in prod). */
    S3_ENDPOINT: z.url(),
    /** R2 expects `auto`; RustFS accepts any region. */
    S3_REGION: z.string().min(1).default("auto"),
    S3_ACCESS_KEY_ID: z.string().min(1),
    S3_SECRET_ACCESS_KEY: z.string().min(1),
    S3_BUCKET: z.string().min(1),
    /** Address buckets as `<endpoint>/<bucket>` rather than a subdomain. */
    S3_FORCE_PATH_STYLE: z.stringbool().default(true),

    /**
     * The document converter (Gotenberg; `converter` in docker-compose.yml):
     * turns Word and PowerPoint uploads into PDFs and counts PDF pages.
     * Reachable only from the app, never from the internet.
     */
    DOCUMENT_CONVERTER_URL: z.url({ protocol: /^https?$/ }),

    /** Outgoing mail over SMTP (Mailpit locally, Resend in production). */
    SMTP_HOST: z.string().min(1),
    /** 465 means implicit TLS; any other port upgrades with STARTTLS. */
    SMTP_PORT: z.coerce.number().int().min(1).max(65_535),
    SMTP_USER: z.string().min(1).optional(),
    SMTP_PASSWORD: z.string().min(1).optional(),
    /** Sender, e.g. `Acme <no-reply@acme.com>`. */
    EMAIL_FROM: z.string().min(3),

    /** Cloudflare Turnstile server-side secret. */
    TURNSTILE_SECRET_KEY: z.string().min(1),

    /** Required unless AI_MOCK is on. */
    ANTHROPIC_API_KEY: z.string().min(1).optional(),
    /**
     * Route Anthropic calls through a proxy such as Cloudflare AI Gateway.
     * Unset means https://api.anthropic.com/v1.
     *
     * Deliberately not `ANTHROPIC_BASE_URL`: coding agents (Claude Code and
     * others) export that name for their own proxy, and a variable in the
     * shell that starts `pnpm dev` outranks `.env.local`, so the app would
     * send its key and every chat call there. The Anthropic SDK reads
     * `ANTHROPIC_BASE_URL` itself when given no URL, so the chat model always
     * passes one (`anthropic-provider.ts`).
     */
    APP_ANTHROPIC_BASE_URL: z.url().optional(),
    /**
     * Answer with a scripted mock model instead of calling Anthropic. The
     * web tools answer from fixtures too (`src/lib/ai/mock/web-fixtures.ts`).
     */
    AI_MOCK: z.stringbool().default(false),
    /**
     * TinyFish (web search and page reading for the chat's web tools).
     * Required unless AI_MOCK is on.
     */
    TINYFISH_API_KEY: z.string().min(1).optional(),

    /**
     * Soniox project API key for voice dictation (`src/lib/dictation/`) and
     * for transcribing attached audio and video (`src/lib/transcription/`).
     * Optional: without it the composer has no microphone button and takes
     * no recordings. For dictation the server only mints short-lived keys
     * with it (the browser streams the audio to Soniox itself); recordings
     * are sent by the server.
     */
    SONIOX_API_KEY: z.string().min(1).optional(),
    /**
     * The region of the Soniox project the key belongs to (keys are per
     * region): audio and transcripts are processed and kept there.
     */
    SONIOX_REGION: z.enum(SONIOX_REGIONS).default("us"),

    /**
     * Composio project API key: users connect third-party apps (Gmail,
     * Slack, ...) and the chat acts in them (`src/lib/connections/`).
     * Unset turns connections off unless COMPOSIO_MOCK is on. Passed to the
     * client explicitly; nothing reads Composio's own `COMPOSIO_*` names.
     */
    COMPOSIO_API_KEY: z.string().min(1).optional(),
    /**
     * Answer connection calls with a scripted in-process fake instead of
     * Composio (tests, e2e). Wins over COMPOSIO_API_KEY when both are set.
     */
    COMPOSIO_MOCK: z.stringbool().default(false),

    /**
     * Users may add their own MCP servers (`src/lib/mcp/`): the server then
     * connects to addresses they type (public ones, over https). False
     * turns the feature off.
     */
    MCP_SERVERS_ENABLED: z.stringbool().default(true),
    /**
     * Tests only: comma-separated origins (`http://127.0.0.1:4711`) an MCP
     * server may have although they are private or not https. Never set it
     * where real users are: it opens those addresses to all of them.
     */
    MCP_TEST_ORIGINS: z
      .string()
      .default("")
      .transform((value) => value.split(",").filter(Boolean))
      .pipe(z.array(z.url({ protocol: /^https?$/ }))),

    /**
     * Creem API key: paid plans and their monthly credits
     * (`src/lib/billing/`). A `creem_test_` key talks to the test store,
     * any other to the live one. Unset turns billing off unless CREEM_MOCK
     * is on. Needs CREEM_WEBHOOK_SECRET with it.
     */
    CREEM_API_KEY: z.string().min(1).optional(),
    /**
     * The signing secret of the webhook endpoint registered at Creem for
     * `/api/billing/webhook` (each endpoint has its own; test and live
     * differ). Every delivery is verified with it.
     */
    CREEM_WEBHOOK_SECRET: z.string().min(1).optional(),
    /**
     * Answer billing calls with a scripted in-process fake instead of
     * Creem (tests, e2e). Wins over CREEM_API_KEY when both are set.
     */
    CREEM_MOCK: z.stringbool().default(false),

    /**
     * PostHog's API, used only to delete a person when their account is
     * deleted (`src/lib/analytics/outbox.ts`): a personal API key with
     * `person:write`, and the project's numeric id. Required in production
     * once NEXT_PUBLIC_POSTHOG_KEY is set.
     */
    POSTHOG_PERSONAL_API_KEY: z.string().min(1).optional(),
    POSTHOG_PROJECT_ID: z.string().regex(/^\d+$/).optional(),
    /**
     * The API's host. Follows from NEXT_PUBLIC_POSTHOG_HOST on PostHog
     * Cloud; needed only when that is a proxy on our own domain.
     */
    POSTHOG_APP_HOST: z.url({ protocol: /^https?$/ }).optional(),

    /**
     * Build only: a PostHog personal API key with `error_tracking:write`.
     * `next build` then uploads the source maps (and removes them from the
     * output), so stack traces name our files. Needs POSTHOG_PROJECT_ID.
     */
    POSTHOG_SOURCEMAPS_KEY: z.string().min(1).optional(),
    /** Build only: the release the source maps belong to (the commit). */
    APP_RELEASE: z.string().min(1).optional(),

    /** HMAC key for signed tool-approval tokens. */
    TOOL_APPROVAL_SECRET: z.string().min(32),
    /**
     * Encrypts workflow payloads (chat history, streamed answers, tool
     * inputs and outputs) at rest in Postgres. A JSON list of root keys:
     * `[{ "id": "k1", "from": "2026-01-01T00:00:00Z", "key": "<base64 32 bytes>" }]`.
     * Required in production; the Workflow SDK reads it itself.
     */
    WORKFLOW_POSTGRES_ENCRYPTION_KEYS: workflowEncryptionKeysSchema.optional(),
    /**
     * Which Workflow SDK World runs durable chat turns. Read by the SDK
     * itself; declared here so a missing value fails at startup instead of
     * silently falling back to the in-memory development World.
     */
    WORKFLOW_TARGET_WORLD: z.literal("@workflow/world-postgres").optional(),

    /** Google sign-in. Set both or neither. */
    GOOGLE_CLIENT_ID: z.string().min(1).optional(),
    GOOGLE_CLIENT_SECRET: z.string().min(1).optional(),

    /**
     * Trust `CF-Connecting-IP` as the client IP. Turn on only when every
     * request reaches the app through Cloudflare; otherwise clients can spoof
     * the header and dodge IP rate limits. Off, the TCP peer address is the
     * client IP (src/lib/auth/client-ip.ts). Required in production: the
     * right value depends on how the server is reached, so it is never
     * guessed. Unset (development) means false.
     */
    TRUST_CLOUDFLARE_PROXY: z.stringbool().optional(),

    /**
     * The port the server listens on. Next.js sets it itself before the
     * server starts (`next dev`, `next start`, the standalone server); the
     * workflow worker delivers to it over loopback.
     */
    PORT: z.coerce.number().int().min(1).max(65_535).optional(),

    /**
     * Part of every local replica's epoch (`src/lib/sync/`): change it and
     * every browser drops its local copy of the chats and fetches them
     * again (after restoring a backup, say).
     */
    SYNC_EPOCH: z
      .string()
      .regex(/^[A-Za-z0-9_-]{1,32}$/)
      .default("1"),
    /** False: browsers keep no copy of the chats on the device. */
    SYNC_PERSISTENCE: z.stringbool().default(true),

    /**
     * Next.js's own switch: when true it leaves SIGTERM/SIGINT to the app,
     * which shuts the workflow worker down in order and exits
     * (`src/server-startup.ts`). Set by the Dockerfile and `pnpm start`.
     */
    NEXT_MANUAL_SIG_HANDLE: z.stringbool().default(false),
  },
  client: {
    NEXT_PUBLIC_APP_URL: z.url().default("http://localhost:3000"),
    /** Cloudflare Turnstile site key (public). */
    NEXT_PUBLIC_TURNSTILE_SITE_KEY: z.string().min(1),
    /**
     * PostHog project key (`phc_...`, public): analytics, errors, logs and
     * AI observability (`src/lib/analytics/`). Unset turns all of it off.
     */
    NEXT_PUBLIC_POSTHOG_KEY: z.string().min(1).optional(),
    /**
     * PostHog's ingestion host, which decides the region the data lives in:
     * https://eu.i.posthog.com or https://us.i.posthog.com, or a proxy to
     * one of them. No default: required with the key.
     */
    NEXT_PUBLIC_POSTHOG_HOST: z.url({ protocol: /^https?$/ }).optional(),
  },
  // Client vars must be referenced explicitly so Next.js can inline them.
  experimental__runtimeEnv: {
    NEXT_PUBLIC_APP_URL: process.env.NEXT_PUBLIC_APP_URL,
    NEXT_PUBLIC_TURNSTILE_SITE_KEY: process.env.NEXT_PUBLIC_TURNSTILE_SITE_KEY,
    NEXT_PUBLIC_POSTHOG_KEY: process.env.NEXT_PUBLIC_POSTHOG_KEY,
    NEXT_PUBLIC_POSTHOG_HOST: process.env.NEXT_PUBLIC_POSTHOG_HOST,
  },
  // Rules that span several variables. Server vars only exist on the server.
  createFinalSchema: (shape, isServer) =>
    z.object(shape).superRefine((values, ctx) => {
      if (!isServer) {
        return;
      }
      for (const { key, message } of missingVariables(values)) {
        ctx.addIssue({ code: "custom", path: [key], message });
      }
      // Chats are private data and sit in the workflow tables: a production
      // server never stores them unencrypted.
      if (
        values.NODE_ENV === "production" &&
        !values.WORKFLOW_POSTGRES_ENCRYPTION_KEYS
      ) {
        ctx.addIssue({
          code: "custom",
          path: ["WORKFLOW_POSTGRES_ENCRYPTION_KEYS"],
          message: "Required in production.",
        });
      }
      if (
        values.NODE_ENV === "production" &&
        values.TRUST_CLOUDFLARE_PROXY === undefined
      ) {
        ctx.addIssue({
          code: "custom",
          path: ["TRUST_CLOUDFLARE_PROXY"],
          message:
            "Required in production: true when every request comes through Cloudflare, false otherwise (docs/deployment.md).",
        });
      }
      // A key without its webhook secret would take payments and never
      // hear of them.
      if (
        values.CREEM_API_KEY &&
        !values.CREEM_MOCK &&
        !values.CREEM_WEBHOOK_SECRET
      ) {
        ctx.addIssue({
          code: "custom",
          path: ["CREEM_WEBHOOK_SECRET"],
          message: "Required with CREEM_API_KEY.",
        });
      }
      if (!values.GOOGLE_CLIENT_ID !== !values.GOOGLE_CLIENT_SECRET) {
        ctx.addIssue({
          code: "custom",
          path: ["GOOGLE_CLIENT_SECRET"],
          message: "Set GOOGLE_CLIENT_ID and GOOGLE_CLIENT_SECRET together.",
        });
      }
    }),
  // Treat `FOO=` the same as an unset variable so defaults/required checks apply.
  emptyStringAsUndefined: true,
  // Escape hatch for environments that build without secrets (e.g. Docker image
  // builds). Never set this in a real deploy.
  skipValidation: process.env.SKIP_ENV_VALIDATION === "true",
});
