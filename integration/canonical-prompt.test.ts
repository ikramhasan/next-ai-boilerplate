import { sql } from "drizzle-orm";
import { afterAll, describe, expect, it } from "vitest";
import { closeDb, db } from "@/db/client";
import { canonicalJson } from "@/lib/ai/chat/canonical-prompt";

/*
 * Message parts live in `jsonb`, which reorders object keys. The model
 * wrapper writes tool inputs and outputs in jsonb's own order
 * (`canonical-prompt.ts`) so a stored conversation is sent as the same
 * bytes as during the turn (a changed byte invalidates Claude's thinking
 * signatures). This checks that order against Postgres itself.
 */

async function throughJsonb(value: unknown): Promise<unknown> {
  const result = await db.execute<{ value: unknown }>(
    sql`select ${JSON.stringify(value)}::jsonb as value`,
  );
  return result.rows[0]?.value;
}

afterAll(async () => {
  await closeDb();
});

describe("canonical key order", () => {
  it("is exactly the order Postgres jsonb stores", async () => {
    const outputs = [
      // searchWeb and readWebPage results, keys as the tools build them.
      {
        query: "CJP protests",
        results: [
          {
            title: "T",
            url: "https://www.example.com/a",
            site: "Example",
            snippet: "S",
            date: "2026-12-01",
          },
        ],
      },
      {
        url: "https://www.example.com/a",
        title: "T",
        site: "example.com",
        description: "D",
        publishedDate: "2026-12-01",
        text: "Body",
        truncated: false,
        links: ["https://www.example.com/b"],
      },
      // Keys of every length, non-ASCII, digits, nesting.
      {
        zz: 1,
        a: { yy: [1, { b: 2, a: 1 }], x: null },
        ä: true,
        "10": 0,
        "9": 0,
      },
    ];
    for (const output of outputs) {
      const stored = await throughJsonb(output);
      expect(JSON.stringify(stored)).toBe(
        JSON.stringify(canonicalJson(output)),
      );
      expect(JSON.stringify(canonicalJson(stored))).toBe(
        JSON.stringify(canonicalJson(output)),
      );
    }
  });
});
