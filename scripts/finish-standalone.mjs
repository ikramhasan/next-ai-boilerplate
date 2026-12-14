import { cpSync } from "node:fs";

/*
 * Run by `pnpm build` after `next build`: completes the standalone server in
 * `.next/standalone` (what `pnpm start` and the Docker image run).
 *
 * - The static assets, which Next.js leaves out of it.
 * - The request guard (`src/request-guard/`), which Node loads before the
 *   server with `--import` and runs as is (it is not part of the bundle).
 */
cpSync(".next/static", ".next/standalone/.next/static", { recursive: true });
cpSync("src/request-guard", ".next/standalone/request-guard", {
  recursive: true,
  filter: (path) => !path.endsWith(".test.ts"),
});
