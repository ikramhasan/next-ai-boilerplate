import { readdirSync, readFileSync } from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";

/*
 * Conversation content (chat titles, message parts, tool inputs and
 * outputs, attachments, run details) reaches an admin only through
 * `src/lib/admin/chats.ts`, which records every read in the audit log.
 * These read every other module in `src/lib/admin/` and fail when one
 * could read content: importing the tables or loaders that hold it, or
 * naming the columns that do (through Drizzle or in raw SQL).
 *
 * What stays allowed: `chat` for counts, ids and owners (never
 * `chat.title`, never a whole row), `run` and `model_call` (metadata),
 * `tool_charge` and the `charge` view (what a model call or a tool request
 * cost: an operation's name, units and money, never its input or output),
 * and counting messages in raw SQL. `feedback.ts` alone may read
 * `message_feedback` (a rating and its note are addressed to the people
 * running the app); it gets nothing more of the conversation than any
 * other module.
 *
 * `share-reports.ts` alone may read shares, and only of reported chats: the
 * link's state and what reporters wrote to the people running the app.
 *
 * Saved memories (`memory`) are conversation content with no audited view:
 * no module in `src/lib/admin/`, `chats.ts` included, reads them.
 */

const DIR = import.meta.dirname;
const AUDITED = "chats.ts";
/** The one module (besides `chats.ts`) that reads `message_feedback`. */
const FEEDBACK = "feedback.ts";

/** The one module that reads shares and the reports about them. */
const REPORTS = "share-reports.ts";

const modules = readdirSync(DIR)
  .filter(
    (name) =>
      /\.tsx?$/.test(name) && !/\.test\.tsx?$/.test(name) && name !== AUDITED,
  )
  .map((name) => ({
    name,
    text: readFileSync(path.join(DIR, name), "utf8"),
  }));

/** The names a module imports from `source` (`a as b` gives `a`). */
function importsFrom(text: string, source: RegExp): string[] {
  const names: string[] = [];
  for (const match of text.matchAll(
    /import\s*(?:type\s*)?\{([^}]*)\}\s*from\s*["']([^"']+)["']/g,
  )) {
    if (!source.test(match[2] ?? "")) {
      continue;
    }
    for (const part of (match[1] ?? "").split(",")) {
      const name = part
        .replace(/\btype\b/, "")
        .split(/\s+as\s+/)[0]
        ?.trim();
      if (name) {
        names.push(name);
      }
    }
  }
  return names;
}

/**
 * What may be imported from each module that holds or loads content
 * (`only`: just in that module; elsewhere nothing of it).
 */
const ALLOWED_IMPORTS: {
  source: RegExp;
  allowed: Set<string>;
  only?: string;
}[] = [
  {
    source: /(^@\/db\/schema\/chat$)|(\/schema\/chat$)/,
    allowed: new Set(["chat", "run", "modelCall", "charge", "toolCharge"]),
  },
  {
    source: /(^@\/db\/schema\/attachment$)|(\/schema\/attachment$)/,
    allowed: new Set(),
  },
  {
    source: /(^@\/db\/schema\/feedback$)|(\/schema\/feedback$)/,
    allowed: new Set(["messageFeedback"]),
    only: FEEDBACK,
  },
  {
    // Never who was invited (`chatShareRecipient`).
    source: /(^@\/db\/schema\/share$)|(\/schema\/share$)/,
    allowed: new Set(["chatShare", "shareReport"]),
    only: REPORTS,
  },
  {
    // Notices tell the owner and return nothing; the rest says who was
    // invited or loads the conversation.
    source: /^@\/lib\/sharing\/(?!limits$)/,
    allowed: new Set(["sendShareRemovedNotice"]),
    only: REPORTS,
  },
  { source: /^@\/lib\/feedback\/(store|actions)$/, allowed: new Set() },
  {
    source: /^@\/lib\/ai\/chat\/data$/,
    allowed: new Set([
      "getUsageSummary",
      "getTodaySpend",
      "UsageSummary",
      "TodaySpend",
      "UsageScope",
      "UsageTotals",
      "UsageCredits",
    ]),
  },
  { source: /^@\/lib\/ai\/chat\/chat-store$/, allowed: new Set() },
  { source: /^@\/lib\/ai\/chat\/run-details$/, allowed: new Set() },
  { source: /^@\/lib\/ai\/chat\/history$/, allowed: new Set() },
  { source: /^@\/lib\/ai\/chat\/questions$/, allowed: new Set() },
  { source: /^@\/lib\/attachments\/(store|model|serve)$/, allowed: new Set() },
  // Users' own MCP servers: their addresses, secrets and tools.
  {
    source: /(^@\/db\/schema\/mcp$)|(\/schema\/mcp$)/,
    allowed: new Set(),
  },
  { source: /^@\/lib\/mcp\//, allowed: new Set() },
  { source: /^\.\/chats$/, allowed: new Set() },
];

/**
 * The literal text of every template literal (raw SQL included), each
 * without its `${...}` interpolations, which are scanned on their own
 * (they nest: `${sql.join(parts, sql`, `)}`).
 */
function sqlTexts(text: string): string[] {
  const found: string[] = [];
  /** Reads the template starting after its backtick; returns the end index. */
  function template(start: number): number {
    let literal = "";
    let index = start;
    while (index < text.length) {
      const char = text[index];
      if (char === "\\") {
        literal += text.slice(index, index + 2);
        index += 2;
      } else if (char === "`") {
        found.push(literal);
        return index + 1;
      } else if (char === "$" && text[index + 1] === "{") {
        index = interpolation(index + 2);
      } else {
        literal += char;
        index += 1;
      }
    }
    found.push(literal);
    return index;
  }
  /** Skips code up to the matching `}`, reading nested templates. */
  function interpolation(start: number): number {
    let depth = 1;
    let index = start;
    while (index < text.length && depth > 0) {
      const char = text[index];
      if (char === "`") {
        index = template(index + 1);
        continue;
      }
      if (char === "{") {
        depth += 1;
      } else if (char === "}") {
        depth -= 1;
      }
      index += 1;
    }
    return index;
  }
  for (const match of text.matchAll(/\bsql(?:<[^`(]*?>)?`/g)) {
    template((match.index ?? 0) + match[0].length);
  }
  return found;
}

const CONTENT_COLUMNS =
  /\b(title|parts|input|output|filename|storage_key|original_key|thumbnail_key|questions?|answers?)\b/i;

describe("conversation content in src/lib/admin/", () => {
  it("finds the modules (the scan works)", () => {
    expect(modules.length).toBeGreaterThan(8);
    expect(modules.some((entry) => entry.name === "user-detail.ts")).toBe(true);
    const audited = readFileSync(path.join(DIR, AUDITED), "utf8");
    // The audited module does what the scan forbids elsewhere.
    expect(importsFrom(audited, /^@\/lib\/ai\/chat\/data$/)).toContain(
      "readChatBranch",
    );
    expect(audited).toMatch(/chat\.title/);
  });

  it("is never imported outside chats.ts", () => {
    const offenders = modules.flatMap((entry) =>
      ALLOWED_IMPORTS.flatMap(({ source, allowed, only }) =>
        importsFrom(entry.text, source)
          .filter(
            (name) =>
              !allowed.has(name) || (only !== undefined && entry.name !== only),
          )
          .map((name) => `${entry.name}: imports ${name} (${source})`),
      ),
    );
    expect(offenders).toEqual([]);
  });

  it("lets feedback.ts read ratings and notes, and nothing more", () => {
    const feedback = modules.find((entry) => entry.name === FEEDBACK);
    expect(feedback).toBeDefined();
    // The scan sees its import (so the rules above apply to it).
    expect(
      importsFrom(feedback?.text ?? "", /^@\/db\/schema\/feedback$/),
    ).toEqual(["messageFeedback"]);
    // Nothing of the conversation but ids from the chat tables.
    expect(importsFrom(feedback?.text ?? "", /^@\/db\/schema\/chat$/)).toEqual(
      [],
    );
    // No raw-SQL reach into the content tables either.
    for (const query of sqlTexts(feedback?.text ?? "")) {
      expect(query).not.toMatch(
        /\b(from|join)\s+"?(message|chat|attachment|tool_call)\b/i,
      );
    }
  });

  it("lets share-reports.ts read reported links, and nothing more", () => {
    const text = modules.find((entry) => entry.name === REPORTS)?.text ?? "";
    // The scan sees its import (so the rules above apply to it).
    expect(importsFrom(text, /^@\/db\/schema\/share$/)).toEqual([
      "chatShare",
      "shareReport",
    ]);
    // Every list and action starts from a report, never from the shares.
    expect(text).not.toMatch(/\.from\(\s*chatShare\s*\)(?!\s*\.where)/);
    for (const query of sqlTexts(text)) {
      expect(query).not.toMatch(
        /\b(from|join)\s+"?(message|chat|attachment|tool_call|chat_share_recipient)\b/i,
      );
    }
  });

  it("never selects a chat's title or a whole chat row outside chats.ts", () => {
    const offenders = modules.flatMap((entry) => {
      const hits = [
        ...entry.text.matchAll(/\bchat\.(title|\$inferSelect)\b/g),
        ...entry.text.matchAll(/\.select\(\s*\)\s*\.from\(\s*chat\s*\)/g),
      ];
      return hits.map((hit) => `${entry.name}: ${hit[0]}`);
    });
    expect(offenders).toEqual([]);
  });

  it("never names a content column in raw SQL outside chats.ts", () => {
    const offenders = modules.flatMap((entry) =>
      sqlTexts(entry.text)
        .filter((query) => CONTENT_COLUMNS.test(query))
        .map((query) => `${entry.name}: ${query.trim().slice(0, 80)}`),
    );
    expect(offenders).toEqual([]);
  });

  it("never reads a conversation's summaries, chats.ts included", () => {
    const every = readdirSync(DIR)
      .filter((name) => /\.tsx?$/.test(name) && !/\.test\.tsx?$/.test(name))
      .map((name) => ({
        name,
        text: readFileSync(path.join(DIR, name), "utf8"),
      }));
    const offenders = every.flatMap((entry) => [
      // The store, the call, or the table from the schema.
      ...[
        ...entry.text.matchAll(
          /["']([^"'\n]*ai\/chat\/compaction-(?:store|run)(?:\.ts)?)["']/g,
        ),
      ].map((hit) => `${entry.name}: imports ${hit[1]}`),
      ...(/\bchatCompaction\b/.test(entry.text)
        ? [`${entry.name}: names chatCompaction`]
        : []),
      ...sqlTexts(entry.text)
        .filter((query) =>
          /\b(from|join|update|into|table)\s+"?chat_compaction"?\b/i.test(
            query,
          ),
        )
        .map((query) => `${entry.name}: ${query.trim().slice(0, 80)}`),
    ]);
    expect(offenders).toEqual([]);
  });

  it("never reads saved memories, chats.ts included", () => {
    const every = readdirSync(DIR)
      .filter((name) => /\.tsx?$/.test(name) && !/\.test\.tsx?$/.test(name))
      .map((name) => ({
        name,
        text: readFileSync(path.join(DIR, name), "utf8"),
      }));
    expect(every.some((entry) => entry.name === AUDITED)).toBe(true);
    const offenders = every.flatMap((entry) => [
      // Any import of the table or the store: static, dynamic or re-export.
      ...[
        ...entry.text.matchAll(
          /["']([^"'\n]*(?:schema\/memory|memory\/store|memory\/actions)(?:\.ts)?)["']/g,
        ),
      ].map((hit) => `${entry.name}: imports ${hit[1]}`),
      ...sqlTexts(entry.text)
        .filter((query) =>
          /\b(from|join|update|into|table)\s+"?memory"?\b/i.test(query),
        )
        .map((query) => `${entry.name}: ${query.trim().slice(0, 80)}`),
    ]);
    expect(offenders).toEqual([]);
  });
});
