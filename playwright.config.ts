import { defineConfig, devices } from "@playwright/test";

// E2E_PORT: run beside another checkout's suite (each needs its own port).
const PORT = Number(process.env.E2E_PORT ?? 3939);
// The stand-in analytics provider (e2e/analytics-server.mts).
const ANALYTICS_PORT = PORT - 1;
// The scripted MCP server users add as their own (e2e/mcp-server.mts).
const MCP_PORT = PORT - 2;
const isCI = Boolean(process.env.CI);
// The projects that flip app-wide switches run after "chromium" so they never
// run beside it on one server. CI shards "chromium" across machines and runs
// these on a machine of their own (its own server and database) with
// E2E_SWITCHES_ONLY set, where there is nothing to wait for: a dependency on
// "chromium" would make Playwright run all of it there too, and shard nothing.
const switchesAfterChromium = !process.env.E2E_SWITCHES_ONLY;

/** End-to-end tests run against a production build, like real users see. */
export default defineConfig({
  testDir: "./e2e",
  fullyParallel: true,
  forbidOnly: isCI,
  retries: isCI ? 2 : 0,
  // CI runs the suite in shards: the shard reporter splits them by how long
  // the tests take, each writes a blob report, and the "E2E report" job
  // merges them into one HTML report (.github/workflows/ci.yml).
  reporter: [
    ["./e2e/shard-reporter.mts"],
    ["list"],
    ...(isCI ? ([["github"], ["blob"]] as const) : []),
  ],
  use: {
    baseURL: `http://localhost:${PORT}`,
    // The attempt that failed, not the retry that passed: a flaky test's
    // trace shows what went wrong.
    trace: "retain-on-first-failure",
    // A click on something that never becomes clickable fails here, naming
    // it, instead of using up the whole test's time without a word.
    actionTimeout: 30_000,
  },
  projects: [
    {
      name: "chromium",
      use: {
        ...devices["Desktop Chrome"],
        // Dictation (e2e/dictation.spec.ts): a fake microphone (a tone)
        // that needs no prompt, so the real capture path runs headless.
        // Audio output goes to a fake sink too: browsers opening the
        // machine's sound device at once can make it fail, and an
        // AudioContext on a failed device never starts.
        permissions: ["microphone"],
        launchOptions: {
          args: [
            "--use-fake-ui-for-media-stream",
            "--use-fake-device-for-media-stream",
            "--disable-audio-output",
          ],
        },
      },
      testIgnore: /(admin-switches|waitlist|announcements)\.spec\.ts/,
    },
    {
      // Closing sign-ups or pausing chat changes the app for every test:
      // these run alone, after all the others.
      name: "app-switches",
      use: { ...devices["Desktop Chrome"] },
      testMatch: /admin-switches\.spec\.ts/,
      dependencies: switchesAfterChromium ? ["chromium"] : [],
    },
    {
      // The waitlist closes sign-ups too: after the switches, never beside.
      name: "waitlist",
      use: { ...devices["Desktop Chrome"] },
      testMatch: /waitlist\.spec\.ts/,
      dependencies: ["app-switches"],
    },
    {
      // An announcement shows on every page: alone too, after the files
      // that close sign-ups (which would refuse this file's new users).
      name: "announcements",
      use: { ...devices["Desktop Chrome"] },
      testMatch: /announcements\.spec\.ts/,
      dependencies: ["waitlist"],
    },
  ],
  webServer: [
    {
      command: `node e2e/analytics-server.mts ${ANALYTICS_PORT}`,
      url: `http://127.0.0.1:${ANALYTICS_PORT}/_seen`,
      reuseExistingServer: !isCI,
    },
    {
      command: `node e2e/mcp-server.mts ${MCP_PORT}`,
      url: `http://127.0.0.1:${MCP_PORT}/_seen`,
      reuseExistingServer: !isCI,
    },
    {
      // CI builds in an earlier step; locally, build first so tests never run
      // stale code (skipped when nothing the build reads has changed since
      // the last one, scripts/e2e-build.mts). `db:migrate` applies pending migrations, the app's and
      // the workflow tables' (idempotent).
      command: isCI
        ? "pnpm db:migrate && pnpm start"
        : "pnpm db:migrate && node scripts/e2e-build.mts && pnpm start",
      url: `http://localhost:${PORT}/api/health`,
      env: {
        // The storyboard is off in production builds unless opted in.
        ENABLE_STORYBOARD: "true",
        // The suite drives the scripted mock model. Set here, not left to
        // `.env.local`: a developer with a real key there must not have the
        // tests call (and pay for) real Claude.
        AI_MOCK: "true",
        // Connections use the in-process mock provider, never Composio (a
        // real key in `.env.local` is ignored while this is on).
        COMPOSIO_MOCK: "true",
        // Users' own MCP servers may be the scripted one, though it is
        // local and plain http; every other private address stays refused.
        MCP_TEST_ORIGINS: `http://127.0.0.1:${MCP_PORT}`,
        // Billing uses the in-process mock provider too, never Creem.
        CREEM_MOCK: "true",
        // Analytics is on, sent to the stand-in: the server's side of it in
        // every test, the browser's in analytics.spec.ts (it does not start
        // in an automated browser). The two public values are baked into
        // the build.
        NEXT_PUBLIC_POSTHOG_KEY: "phc_e2e",
        NEXT_PUBLIC_POSTHOG_HOST: `http://127.0.0.1:${ANALYTICS_PORT}`,
        POSTHOG_APP_HOST: `http://127.0.0.1:${ANALYTICS_PORT}`,
        POSTHOG_PERSONAL_API_KEY: "phx_e2e",
        POSTHOG_PROJECT_ID: "1",
        // Auth links, origin checks and passkeys are bound to this origin.
        BETTER_AUTH_URL: `http://localhost:${PORT}`,
        NEXT_PUBLIC_APP_URL: `http://localhost:${PORT}`,
        // The port (the standalone server reads it from PORT). The workflow
        // worker delivers its jobs back to this server, and its
        // own queue keeps a `pnpm dev` on the same database from taking them.
        PORT: String(PORT),
        WORKFLOW_POSTGRES_JOB_PREFIX: "e2e_",
      },
      reuseExistingServer: !isCI,
      // Locally this covers the build too, which takes several minutes on a
      // busy machine: giving up on it would throw that work away. A build or
      // server that fails ends the wait at once.
      timeout: isCI ? 180_000 : 900_000,
    },
  ],
});
