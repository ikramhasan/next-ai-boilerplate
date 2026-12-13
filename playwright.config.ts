import { defineConfig, devices } from "@playwright/test";

const PORT = 3939;
const isCI = Boolean(process.env.CI);

/** End-to-end tests run against a production build, like real users see. */
export default defineConfig({
  testDir: "./e2e",
  fullyParallel: true,
  forbidOnly: isCI,
  retries: isCI ? 2 : 0,
  reporter: isCI ? [["github"], ["html", { open: "never" }]] : "list",
  use: {
    baseURL: `http://localhost:${PORT}`,
    trace: "on-first-retry",
  },
  projects: [{ name: "chromium", use: { ...devices["Desktop Chrome"] } }],
  webServer: {
    // CI builds in an earlier step; locally, build first so tests never run stale code.
    command: isCI
      ? `pnpm start --port ${PORT}`
      : `pnpm build && pnpm start --port ${PORT}`,
    url: `http://localhost:${PORT}/api/health`,
    env: {
      // The storyboard is off in production builds unless opted in.
      ENABLE_STORYBOARD: "true",
      // Auth links, origin checks and passkeys are bound to this origin.
      BETTER_AUTH_URL: `http://localhost:${PORT}`,
      NEXT_PUBLIC_APP_URL: `http://localhost:${PORT}`,
    },
    reuseExistingServer: !isCI,
    timeout: 180_000,
  },
});
