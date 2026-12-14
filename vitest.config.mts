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
    include: ["src/**/*.test.{ts,tsx}"],
    setupFiles: ["./vitest.setup.ts"],
    restoreMocks: true,
    unstubGlobals: true,
  },
});
