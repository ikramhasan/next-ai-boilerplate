import { readdirSync, readFileSync, statSync } from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";

/*
 * The `admin` table (who is an admin) is written only by the CLI
 * (`scripts/admin.mts`, outside `src/`), and `admin_event` is append-only.
 * These read every source file under `src/` and fail on any code that
 * could write them: an insert, update or delete through Drizzle (whatever
 * the import is called) or in raw SQL.
 */

const SRC = path.resolve(import.meta.dirname, "../..");

function sourceFiles(dir: string): string[] {
  return readdirSync(dir).flatMap((name) => {
    const full = path.join(dir, name);
    if (statSync(full).isDirectory()) {
      return sourceFiles(full);
    }
    return /\.(ts|tsx|mts|js|mjs)$/.test(name) && !/\.test\.tsx?$/.test(name)
      ? [full]
      : [];
  });
}

const files = sourceFiles(SRC).map((file) => ({
  file: path.relative(SRC, file),
  text: readFileSync(file, "utf8"),
}));

/** The local names a file gives to an export of `@/db/schema/admin`. */
function localNames(text: string, exported: string): string[] {
  const names: string[] = [];
  const imports = text.matchAll(
    /import\s*(?:type\s*)?\{([^}]*)\}\s*from\s*["'](?:@\/db\/schema\/admin|(?:\.\.?\/)+(?:db\/)?schema\/admin|\.\/admin)["']/g,
  );
  for (const match of imports) {
    for (const part of (match[1] ?? "").split(",")) {
      const [name, alias] = part
        .replace(/\btype\b/, "")
        .split(/\s+as\s+/)
        .map((piece) => piece.trim());
      if (name === exported) {
        names.push(alias ?? name);
      }
    }
  }
  return names;
}

function drizzleWrites(text: string, name: string): string[] {
  const escaped = name.replace(/[$]/g, "\\$");
  const pattern = new RegExp(
    `\\.(insert|update|delete)\\(\\s*${escaped}\\s*[),]`,
    "g",
  );
  return [...text.matchAll(pattern)].map((match) => match[0]);
}

describe("the admin table", () => {
  it("is found by the scan (the scan works)", () => {
    expect(files.length).toBeGreaterThan(100);
    expect(
      files.some((entry) => localNames(entry.text, "admin").length > 0),
    ).toBe(true);
  });

  it("is never written through Drizzle in src/", () => {
    const offenders = files.flatMap((entry) =>
      localNames(entry.text, "admin").flatMap((name) =>
        drizzleWrites(entry.text, name).map((hit) => `${entry.file}: ${hit}`),
      ),
    );
    expect(offenders).toEqual([]);
  });

  it("is never written in raw SQL in src/", () => {
    const pattern =
      /\b(insert\s+into|update|delete\s+from|truncate(?:\s+table)?|alter\s+table|drop\s+table)\s+(?:"?public"?\.)?"?admin"?(?![\w"])/gi;
    const offenders = files.flatMap((entry) =>
      [...entry.text.matchAll(pattern)].map(
        (match) => `${entry.file}: ${match[0]}`,
      ),
    );
    expect(offenders).toEqual([]);
  });

  it("is not a model Better Auth knows", () => {
    const auth = files.find((entry) => entry.file === "lib/auth/auth.ts");
    expect(auth?.text).toContain("schema: authSchema");
    expect(auth?.text).not.toMatch(/schema\/admin/);
    const authSchema = files.find(
      (entry) => entry.file === "db/schema/auth.ts",
    );
    expect(authSchema?.text).not.toMatch(/\b(role|isAdmin|is_admin)\b/);
  });
});

describe("the admin audit log", () => {
  it("is only ever inserted into", () => {
    const offenders = files.flatMap((entry) => [
      ...localNames(entry.text, "adminEvent").flatMap((name) =>
        drizzleWrites(entry.text, name)
          .filter((hit) => !hit.startsWith(".insert"))
          .map((hit) => `${entry.file}: ${hit}`),
      ),
      ...[
        ...entry.text.matchAll(
          /\b(update|delete\s+from|truncate)\s+"?admin_event"?/gi,
        ),
      ].map((match) => `${entry.file}: ${match[0]}`),
    ]);
    expect(offenders).toEqual([]);
  });
});
