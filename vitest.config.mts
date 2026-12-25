import react from "@vitejs/plugin-react";
import { defineConfig } from "vitest/config";

export default defineConfig({
  plugins: [react()],
  resolve: {
    // Resolve the `@/*` alias from tsconfig.json.
    tsconfigPaths: true,
  },
  test: {
    // Most tests are pure logic and need no DOM. A test that renders or
    // touches browser APIs opts in with `// @vitest-environment jsdom` on
    // its first line.
    environment: "node",
    // A fresh worker per file, on purpose: modules here keep state at module
    // level (stores, caches, `globalThis` singletons) and tests stub
    // globals, so sharing workers would let one file's state leak into the
    // next. The suite is small; the startup cost is the price.
    isolate: true,
    include: [
      "src/**/*.test.{ts,tsx}",
      "scripts/**/*.test.mts",
      "perf/**/*.test.mts",
    ],
    setupFiles: ["./vitest.setup.ts"],
    restoreMocks: true,
    unstubGlobals: true,
    // `pnpm test:coverage` (CI's unit job). Pages, components and server
    // code are mostly covered by the integration and end-to-end suites, so
    // the unit figure is low on purpose; the thresholds are a ratchet at
    // today's level: code added without tests cannot drag it down. Raise
    // them when coverage rises; never lower them to let a change through.
    coverage: {
      provider: "v8",
      include: ["src/**/*.{ts,tsx}", "scripts/**/*.mts"],
      exclude: ["**/*.test.{ts,tsx,mts}", "src/stories/**"],
      reporter: ["text-summary", "html", "json-summary"],
      reportsDirectory: "coverage",
      thresholds: {
        statements: 27,
        branches: 23,
        functions: 22,
        lines: 27,
      },
    },
  },
});
