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
 */
export const env = createEnv({
  server: {
    NODE_ENV: z
      .enum(["development", "test", "production"])
      .default("development"),
    /** Serve /storyboard in production builds (always on in development). */
    ENABLE_STORYBOARD: z.stringbool().default(false),
  },
  client: {
    NEXT_PUBLIC_APP_URL: z.url().default("http://localhost:3000"),
  },
  // Client vars must be referenced explicitly so Next.js can inline them.
  experimental__runtimeEnv: {
    NEXT_PUBLIC_APP_URL: process.env.NEXT_PUBLIC_APP_URL,
  },
  // Treat `FOO=` the same as an unset variable so defaults/required checks apply.
  emptyStringAsUndefined: true,
  // Escape hatch for environments that build without secrets (e.g. Docker image
  // builds). Never set this in a real deploy.
  skipValidation: process.env.SKIP_ENV_VALIDATION === "true",
});
