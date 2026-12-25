/*
 * Gather everything `scripts/db-migrate.mts` (and the admin CLI,
 * `scripts/admin.mts`, which needs only `pg`, and the backup job,
 * `scripts/backup.mts`, which adds the S3 client) needs at runtime into one
 * directory, for the Docker image's `migrate` target: the scripts, the
 * app's migrations, and only the files of `pg`, the S3 client and the Workflow SDK's
 * bootstrap (graphile-worker, its migrations) that they load. The same file
 * tracing Next.js uses for its standalone output finds them, so the image
 * carries a few megabytes instead of every production dependency.
 *
 *   node scripts/bundle-migrate.mjs <out-dir>
 *
 * Plain JavaScript: it runs in the image build before anything is compiled.
 */
import {
  cpSync,
  lstatSync,
  mkdirSync,
  readlinkSync,
  symlinkSync,
} from "node:fs";
import { createRequire } from "node:module";
import path from "node:path";

const root = process.cwd();
const out = path.resolve(process.argv[2] ?? ".migrate");
const require = createRequire(path.join(root, "package.json"));
// Next.js's copy of @vercel/nft (the tracer behind `output: "standalone"`).
const { nodeFileTrace } = require("next/dist/compiled/@vercel/nft");

const worldEntry = require.resolve("@workflow/world-postgres");
const worldSetup = path.join(path.dirname(worldEntry), "..", "bin", "setup.js");
const { fileList } = await nodeFileTrace(
  [worldSetup, require.resolve("pg"), require.resolve("@aws-sdk/client-s3")],
  { base: root },
);

// The packages' own top-level links, which the script resolves through.
const files = new Set([
  ...fileList,
  "node_modules/pg",
  "node_modules/@aws-sdk/client-s3",
  "node_modules/@workflow/world-postgres",
]);

for (const file of [...files].sort()) {
  const from = path.join(root, file);
  const to = path.join(out, file);
  mkdirSync(path.dirname(to), { recursive: true });
  if (lstatSync(from).isSymbolicLink()) {
    symlinkSync(readlinkSync(from), to);
  } else if (lstatSync(from).isFile()) {
    cpSync(from, to);
  }
}
for (const extra of [
  "package.json",
  "drizzle",
  "scripts/db-migrate.mts",
  // The admin CLI (`node scripts/admin.mts grant <email>`): same needs.
  "scripts/admin.mts",
  // The backup job, which also needs the PostgreSQL programs (Dockerfile).
  "scripts/backup.mts",
  "scripts/backup",
]) {
  cpSync(path.join(root, extra), path.join(out, extra), {
    recursive: true,
    filter: (file) => !/\.test\.mts$|test-seed\.sql$/.test(file),
  });
}
console.info(`[bundle-migrate] ${files.size} files -> ${out}`);
