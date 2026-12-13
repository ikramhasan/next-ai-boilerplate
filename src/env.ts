import { createEnv } from "@t3-oss/env-nextjs";
import { z } from "zod";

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
     * Unset means api.anthropic.com.
     */
    ANTHROPIC_BASE_URL: z.url().optional(),
    /** Answer with a scripted mock model instead of calling Anthropic. */
    AI_MOCK: z.stringbool().default(false),

    /** HMAC key for signed tool-approval tokens. */
    TOOL_APPROVAL_SECRET: z.string().min(32),
    /** Encrypts workflow payloads at rest in Postgres (optional for now). */
    WORKFLOW_POSTGRES_ENCRYPTION_KEYS: z.string().min(1).optional(),

    /** Google sign-in. Set both or neither. */
    GOOGLE_CLIENT_ID: z.string().min(1).optional(),
    GOOGLE_CLIENT_SECRET: z.string().min(1).optional(),

    /**
     * Trust `CF-Connecting-IP` as the client IP. Turn on only when every
     * request reaches the app through Cloudflare; otherwise clients can spoof
     * the header and dodge IP rate limits.
     */
    TRUST_CLOUDFLARE_PROXY: z.stringbool().default(false),
  },
  client: {
    NEXT_PUBLIC_APP_URL: z.url().default("http://localhost:3000"),
    /** Cloudflare Turnstile site key (public). */
    NEXT_PUBLIC_TURNSTILE_SITE_KEY: z.string().min(1),
  },
  // Client vars must be referenced explicitly so Next.js can inline them.
  experimental__runtimeEnv: {
    NEXT_PUBLIC_APP_URL: process.env.NEXT_PUBLIC_APP_URL,
    NEXT_PUBLIC_TURNSTILE_SITE_KEY: process.env.NEXT_PUBLIC_TURNSTILE_SITE_KEY,
  },
  // Rules that span several variables. Server vars only exist on the server.
  createFinalSchema: (shape, isServer) =>
    z.object(shape).superRefine((values, ctx) => {
      if (!isServer) {
        return;
      }
      // The mock model is never a silent fallback: without an API key the app
      // refuses to start unless someone explicitly opted into AI_MOCK.
      if (!(values.AI_MOCK || values.ANTHROPIC_API_KEY)) {
        ctx.addIssue({
          code: "custom",
          path: ["ANTHROPIC_API_KEY"],
          message: "Required unless AI_MOCK=true.",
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
