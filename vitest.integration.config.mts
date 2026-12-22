import { existsSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { defineConfig } from "vitest/config";

// Integration tests talk to the real local services (`pnpm services:up`).
// Locally they read `.env.local` like the app does; CI sets the variables on
// the job instead. Real environment variables win over the file.
//
// The mock model is forced first, so a real Anthropic key in `.env.local`
// can never make a test call (and pay for) real Claude. Likewise the mock
// Composio: the live contract test builds its own client on purpose.
process.env.AI_MOCK = "true";
process.env.COMPOSIO_MOCK = "true";
// And the mock billing provider: no test ever reaches Creem, whatever key
// `.env.local` holds (the live contract test builds its own client).
process.env.CREEM_MOCK = "true";
// And no analytics: test users never reach a real project.
process.env.NEXT_PUBLIC_POSTHOG_KEY = "";
if (existsSync(".env.local")) {
  process.loadEnvFile(".env.local");
}

export default defineConfig({
  resolve: {
    tsconfigPaths: true,
    alias: {
      // `server-only` throws outside React Server Components; the modules
      // under test are server code, so load its no-op build instead.
      "server-only": fileURLToPath(
        new URL("./node_modules/server-only/empty.js", import.meta.url),
      ),
    },
  },
  test: {
    environment: "node",
    include: ["integration/**/*.test.ts"],
    // The suites share one database and bucket; run files one at a time.
    fileParallelism: false,
    testTimeout: 15_000,
    hookTimeout: 15_000,
  },
});
