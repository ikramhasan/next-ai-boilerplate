import { existsSync } from "node:fs";
import { defineConfig } from "drizzle-kit";

// drizzle-kit runs outside Next.js, which is what normally loads `.env.local`.
// Real environment variables (CI, production) take precedence over the file.
if (existsSync(".env.local")) {
  process.loadEnvFile(".env.local");
}

const url = process.env.DATABASE_URL;
if (!url) {
  throw new Error("DATABASE_URL is not set (see .env.example).");
}

export default defineConfig({
  dialect: "postgresql",
  // One file per feature; a new file is picked up without editing anything.
  schema: "./src/db/schema/*.ts",
  out: "./drizzle",
  casing: "snake_case",
  dbCredentials: { url },
  // Only manage `public`. The Workflow SDK keeps its tables in the `workflow`
  // and `graphile_worker` schemas; generated migrations must never touch them.
  schemaFilter: ["public"],
  verbose: true,
});
