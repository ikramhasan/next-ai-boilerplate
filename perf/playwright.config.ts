import { defineConfig, devices } from "@playwright/test";

/*
 * The performance harness (perf/README.md). Not part of `pnpm test:e2e`:
 * that config's `testDir` is `./e2e`. Run it with `pnpm perf`, which sets
 * the variables below and writes the report.
 *
 * One worker, no retries, no parallelism: every measurement runs alone on
 * the machine. Against a production build, like the e2e suite.
 */

// PERF_PORT: its own port, so it never reuses an e2e or dev server.
const PORT = Number(process.env.PERF_PORT ?? 3941);
// PERF_BUILD=0 (`pnpm perf -- --no-build`): start the existing build.
const build = process.env.PERF_BUILD !== "0";

export default defineConfig({
  testDir: ".",
  testMatch: /\.(setup|spec)\.ts$/,
  fullyParallel: false,
  workers: 1,
  retries: 0,
  forbidOnly: true,
  reporter: "list",
  // Scenarios report their own timings; a slow machine must not fail them.
  timeout: 1_800_000,
  expect: { timeout: 60_000 },
  outputDir: "./.tmp/test-results",
  use: {
    baseURL: `http://localhost:${PORT}`,
    trace: "off",
    video: "off",
    screenshot: "off",
  },
  projects: [
    {
      // One fresh user per run, its chats written straight to Postgres
      // (perf/lib/seed.mts); the scenarios read what it saved.
      name: "seed",
      testMatch: /seed\.setup\.ts$/,
    },
    {
      name: "perf",
      testMatch: /\.spec\.ts$/,
      dependencies: ["seed"],
      use: {
        ...devices["Desktop Chrome"],
        viewport: { width: 1280, height: 800 },
        // Timers and frames in a background tab are throttled: never here.
        launchOptions: {
          args: [
            "--disable-renderer-backgrounding",
            "--disable-background-timer-throttling",
            "--disable-backgrounding-occluded-windows",
          ],
        },
      },
    },
  ],
  webServer: {
    command: build
      ? "pnpm db:migrate && pnpm build && pnpm start"
      : "pnpm db:migrate && pnpm start",
    // The scripts run from the repository root, not from perf/.
    cwd: "..",
    url: `http://localhost:${PORT}/api/health`,
    env: {
      // As in the e2e config: the scripted mock model and mock providers,
      // never a real key from `.env.local`.
      ENABLE_STORYBOARD: "true",
      AI_MOCK: "true",
      COMPOSIO_MOCK: "true",
      CREEM_MOCK: "true",
      BETTER_AUTH_URL: `http://localhost:${PORT}`,
      NEXT_PUBLIC_APP_URL: `http://localhost:${PORT}`,
      PORT: String(PORT),
      // Its own job queue: a dev server or an e2e run on the same
      // database never takes this server's workflow jobs.
      WORKFLOW_POSTGRES_JOB_PREFIX: "perf_",
    },
    // Never measure a server someone else started.
    reuseExistingServer: false,
    timeout: 600_000,
    stdout: "ignore",
    stderr: "pipe",
  },
});
