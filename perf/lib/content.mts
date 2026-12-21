/*
 * Deterministic chat content for the harness: questions and answers that
 * look like real ones (prose, headings, nested lists, tables, fenced code
 * in several languages, inline code, KaTeX, blockquotes), the same bytes on
 * every run, so two runs render exactly the same work.
 */

/** mulberry32: a small seeded generator. */
function random(seed: number): () => number {
  let state = seed >>> 0;
  return () => {
    state = (state + 0x6d2b79f5) >>> 0;
    let t = state;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/** A stable seed from a string. */
export function hash(text: string): number {
  let value = 2166136261;
  for (let index = 0; index < text.length; index++) {
    value ^= text.charCodeAt(index);
    value = Math.imul(value, 16777619);
  }
  return value >>> 0;
}

const WORDS = (
  "the queue keeps every step durable so a restart replays the run from " +
  "its stored history while the database stays the single source of truth " +
  "for messages usage and credits each request is checked against the " +
  "session user and a missing row looks exactly like someone else's row " +
  "cache invalidation happens when the version moves forward and the " +
  "client pulls the changes it has not seen yet streaming text arrives in " +
  "small chunks that the browser renders as they come a component renders " +
  "again only when its props change and memoized blocks skip the work " +
  "latency matters more than throughput for an interactive answer the " +
  "index covers the filter and the sort so the planner never scans the " +
  "table indexes trade write speed for read speed and a migration adds " +
  "columns as nullable first then backfills them in batches"
).split(" ");

const HEADINGS = [
  "Overview",
  "How it works",
  "Trade-offs",
  "A worked example",
  "Edge cases",
  "What to measure",
  "Migration plan",
  "Failure modes",
  "Summary",
  "Next steps",
];

function pick<T>(rng: () => number, items: readonly T[]): T {
  return items[Math.floor(rng() * items.length)] as T;
}

function sentence(rng: () => number): string {
  const length = 8 + Math.floor(rng() * 16);
  const words: string[] = [];
  for (let index = 0; index < length; index++) {
    words.push(pick(rng, WORDS));
  }
  if (rng() < 0.25) {
    const at = Math.floor(rng() * words.length);
    words[at] =
      `\`${pick(rng, ["chatId", "runId", "selectedLeafId", "useChat", "pnpm build", "content-visibility", "EXPLAIN ANALYZE"])}\``;
  }
  if (rng() < 0.15) {
    const at = Math.floor(rng() * words.length);
    words[at] = `**${words[at]}**`;
  }
  const text = words.join(" ");
  return `${text.charAt(0).toUpperCase()}${text.slice(1)}.`;
}

function paragraph(rng: () => number): string {
  const count = 2 + Math.floor(rng() * 4);
  return Array.from({ length: count }, () => sentence(rng)).join(" ");
}

function list(rng: () => number): string {
  const ordered = rng() < 0.4;
  const items = 3 + Math.floor(rng() * 4);
  const lines: string[] = [];
  for (let index = 0; index < items; index++) {
    const marker = ordered ? `${index + 1}.` : "-";
    lines.push(`${marker} ${sentence(rng)}`);
    if (rng() < 0.35) {
      const indent = ordered ? "   " : "  ";
      for (let sub = 0; sub < 2; sub++) {
        lines.push(`${indent}- ${sentence(rng)}`);
      }
    }
  }
  return lines.join("\n");
}

function table(rng: () => number): string {
  const rows = 3 + Math.floor(rng() * 4);
  const lines = [
    "| Option | Latency (ms) | Memory | Notes |",
    "| --- | ---: | ---: | --- |",
  ];
  for (let index = 0; index < rows; index++) {
    lines.push(
      `| ${pick(rng, ["Postgres", "Redis", "IndexedDB", "Memory", "S3", "Queue"])} | ${Math.round(rng() * 400)} | ${Math.round(rng() * 900)} MB | ${pick(rng, WORDS)} ${pick(rng, WORDS)} |`,
    );
  }
  return lines.join("\n");
}

const CODE: Record<string, (rng: () => number, lines: number) => string> = {
  ts: (rng, lines) => {
    const body: string[] = [
      'import { and, eq } from "drizzle-orm";',
      "",
      "export async function loadChat(userId: string, chatId: string) {",
    ];
    for (let index = 0; index < lines; index++) {
      body.push(
        pick(rng, [
          "  const rows = await db.select().from(message).where(eq(message.chatId, chatId));",
          '  if (!row) throw new Error("not found");',
          "  const leaf = rows.find((item) => item.id === selectedLeafId) ?? null;",
          "  for (const row of rows) byParent.set(row.parentId, [...(byParent.get(row.parentId) ?? []), row]);",
          "  // Someone else's chat looks exactly like a missing one.",
          "  const version = await nextVersion(tx, userId);",
          `  const limit = ${Math.round(rng() * 500)};`,
        ]),
      );
    }
    body.push("  return { rows, leaf };", "}");
    return body.join("\n");
  },
  python: (rng, lines) => {
    const body = [
      "from dataclasses import dataclass",
      "",
      "@dataclass",
      "class Sample:",
      "    name: str",
      "    millis: float",
      "",
      "def summarize(samples: list[Sample]) -> dict[str, float]:",
    ];
    for (let index = 0; index < lines; index++) {
      body.push(
        pick(rng, [
          "    values = sorted(s.millis for s in samples)",
          "    median = values[len(values) // 2]",
          '    p90 = values[int(len(values) * 0.9)] if values else float("nan")',
          "    # Outliers are kept: they are the interesting part.",
          `    threshold = ${(rng() * 10).toFixed(2)}`,
          "    total = sum(values)",
        ]),
      );
    }
    body.push('    return {"median": median, "p90": p90}');
    return body.join("\n");
  },
  bash: (rng, lines) => {
    const body = ["#!/usr/bin/env bash", "set -euo pipefail"];
    for (let index = 0; index < lines; index++) {
      body.push(
        pick(rng, [
          "pnpm db:migrate",
          'docker compose up -d --wait postgres s3 "$SERVICE"',
          "curl -sf http://localhost:3000/api/health | jq .",
          `for i in $(seq 1 ${2 + Math.floor(rng() * 8)}); do echo "run $i"; done`,
          'psql "$DATABASE_URL" -c "select count(*) from message"',
          "export NODE_OPTIONS=--max-old-space-size=4096",
        ]),
      );
    }
    return body.join("\n");
  },
  sql: (rng, lines) => {
    const body = [
      "select c.id, c.title, count(m.id) as messages",
      "from chat c",
      "join message m on m.chat_id = c.id",
    ];
    for (let index = 0; index < lines; index++) {
      body.push(
        pick(rng, [
          "where c.user_id = $1",
          "  and c.archived_at is null",
          "group by c.id",
          `having count(m.id) > ${Math.round(rng() * 100)}`,
          "order by c.last_message_at desc",
          "limit 50;",
        ]),
      );
    }
    return body.join("\n");
  },
  json: (rng, lines) => {
    const entries: string[] = [];
    for (let index = 0; index < lines; index++) {
      entries.push(
        `  "${pick(rng, WORDS)}${index}": ${pick(rng, [
          String(Math.round(rng() * 1000)),
          "true",
          "null",
          `"${pick(rng, WORDS)}"`,
          `[${Math.round(rng() * 9)}, ${Math.round(rng() * 9)}]`,
        ])}`,
      );
    }
    return `{\n${entries.join(",\n")}\n}`;
  },
};

const LANGUAGES = Object.keys(CODE);

function code(rng: () => number, long: boolean): string {
  const language = pick(rng, LANGUAGES);
  const lines = long ? 18 + Math.floor(rng() * 25) : 3 + Math.floor(rng() * 8);
  return `\`\`\`${language}\n${CODE[language]?.(rng, lines) ?? ""}\n\`\`\``;
}

const MATH = [
  "$$\nT(n) = 2T\\left(\\frac{n}{2}\\right) + O(n) \\implies T(n) = O(n \\log n)\n$$",
  "$$\n\\text{p}_{90} = x_{\\lceil 0.9 n \\rceil}, \\quad \\sigma = \\sqrt{\\frac{1}{n}\\sum_{i=1}^{n}(x_i - \\bar{x})^2}\n$$",
  "The expected cost is $$E[C] = \\sum_k p_k c_k$$ per request.",
  "$$\n\\begin{aligned} \\text{credits} &= \\left\\lceil \\frac{c \\cdot (10000 + m)}{10^5} \\right\\rceil \\end{aligned}\n$$",
];

/** The next block of an answer; a table and math at most once each. */
function block(
  rng: () => number,
  used: { table: boolean; math: boolean },
): string {
  const kind = rng();
  if (kind < 0.3) {
    return paragraph(rng);
  }
  if (kind < 0.45) {
    return list(rng);
  }
  if (kind < 0.62) {
    return code(rng, rng() < 0.3);
  }
  if (kind < 0.7 && !used.table) {
    used.table = true;
    return table(rng);
  }
  if (kind < 0.76 && !used.math) {
    used.math = true;
    return pick(rng, MATH);
  }
  if (kind < 0.82) {
    return `> ${sentence(rng)} ${sentence(rng)}`;
  }
  return `### ${pick(rng, HEADINGS)}\n\n${paragraph(rng)}`;
}

/**
 * One assistant answer: `size` picks the length band (most are 600-2500
 * characters, some much longer). Deterministic in `seed`.
 */
export function answer(seed: number, marker: string): string {
  const rng = random(seed);
  const roll = rng();
  const target =
    roll < 0.08 ? 4000 + rng() * 3000 : 600 + Math.floor(rng() * 1900);
  const blocks: string[] = [];
  if (rng() < 0.5) {
    blocks.push(`## ${pick(rng, HEADINGS)}`);
  }
  blocks.push(paragraph(rng));
  const used = { table: false, math: false };
  while (blocks.join("\n\n").length < target) {
    blocks.push(block(rng, used));
  }
  // The marker the harness waits for: the end of the answer.
  blocks.push(`${sentence(rng)} ${marker}`);
  return blocks.join("\n\n");
}

/** A user's question (short, sometimes with a pasted snippet). */
export function question(seed: number, marker: string): string {
  const rng = random(seed);
  const text = Array.from({ length: 1 + Math.floor(rng() * 3) }, () =>
    sentence(rng),
  ).join(" ");
  return rng() < 0.15
    ? `${text}\n\n\`\`\`\n${pick(rng, WORDS)}(${pick(rng, WORDS)})\n\`\`\` ${marker}`
    : `${text} ${marker}`;
}

/** A reasoning part's text. */
export function reasoning(seed: number): string {
  const rng = random(seed);
  return Array.from({ length: 2 + Math.floor(rng() * 4) }, () =>
    paragraph(rng),
  ).join("\n\n");
}
