import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import type { Client } from "pg";
import {
  ChatClient,
  type Session,
  signIn,
  storedMessage,
  waitForIdle,
} from "../../e2e/chat-helpers.mts";
import { answer, hash, question, reasoning } from "./content.mts";

/*
 * The harness's data, written straight to Postgres like the e2e tests do:
 * one fresh user per run with threads of every size, and a second user
 * with a sidebar of 3,000 chats. Content is deterministic (content.mts).
 *
 * Tool calls, reasoning and sources are not written by hand: three turns
 * through the scripted mock model (a plain answer, `mock:tool`,
 * `mock:search`) give the exact shape the app stores, and seeded answers
 * reuse those parts with their own text.
 */

const SEED_FILE = "perf/.tmp/seed.json";

export interface SeededChat {
  id: string;
  title: string;
  /** Messages on the selected branch. */
  size: number;
  messageIds: string[];
  /** Text at the very end of the last message. */
  endMarker: string;
}

export interface Seed {
  createdAt: string;
  main: Session & { chats: Record<string, SeededChat> };
  sidebar: Session & { chats: Record<string, SeededChat>; total: number };
}

interface Template {
  parts: Record<string, unknown>[];
  metadata: Record<string, unknown> | null;
}

/** The parts the mock model stores for three kinds of answers. */
async function templates(db: Client, session: Session) {
  const client = new ChatClient(session);
  const result: Record<"plain" | "tool" | "search", Template> = {
    plain: { parts: [], metadata: null },
    tool: { parts: [], metadata: null },
    search: { parts: [], metadata: null },
  };
  const prompts = {
    plain: "Say something.",
    tool: "What time is it? mock:tool",
    search: "Look this up mock:search",
  } as const;
  for (const [kind, prompt] of Object.entries(prompts) as [
    keyof typeof prompts,
    string,
  ][]) {
    const chatId = crypto.randomUUID();
    const response = await client.send(chatId, prompt);
    if (response.status !== 200) {
      throw new Error(`template ${kind}: ${response.status}`);
    }
    await waitForIdle(db, chatId);
    const { rows } = await db.query<{ id: string }>(
      "select id from message where chat_id = $1 and role = 'assistant' order by created_at desc limit 1",
      [chatId],
    );
    const id = rows[0]?.id;
    if (!id) {
      throw new Error(`template ${kind}: no answer`);
    }
    const stored = await storedMessage(db, id);
    result[kind] = {
      parts: stored.parts as unknown as Record<string, unknown>[],
      metadata: (stored.metadata as Record<string, unknown> | null) ?? null,
    };
    // The harness's own scratch chats: not part of the measured data.
    await db.query("delete from chat where id = $1", [chatId]);
  }
  return result;
}

/** An assistant message's parts: a template's shape with our text. */
function assistantParts(
  kinds: Awaited<ReturnType<typeof templates>>,
  seed: number,
  index: number,
  marker: string,
): { parts: unknown[]; metadata: Record<string, unknown> | null } {
  const roll = seed % 100;
  let kind: keyof typeof kinds = "plain";
  if (roll < 10) {
    kind = "search";
  } else if (roll < 25) {
    kind = "tool";
  }
  const keepReasoning = kind !== "plain" || roll < 55;
  const template = kinds[kind];
  const text = answer(seed, marker);
  const lastText = template.parts.findLastIndex((part) => part.type === "text");
  let reasoningSeen = 0;
  const parts = template.parts.flatMap((part, at) => {
    if (part.type === "reasoning") {
      if (!keepReasoning) {
        return [];
      }
      reasoningSeen += 1;
      return [{ ...part, text: reasoning(seed + at) }];
    }
    if (part.type === "text" && at === lastText) {
      return [{ ...part, text }];
    }
    if (typeof part.toolCallId === "string") {
      return [{ ...part, toolCallId: `${part.toolCallId}-${index}` }];
    }
    return [part];
  });
  const metadata = template.metadata ? { ...template.metadata } : null;
  if (metadata && Array.isArray(metadata.reasoningMs)) {
    metadata.reasoningMs = metadata.reasoningMs.slice(0, reasoningSeen);
  }
  return { parts, metadata };
}

/** A thread of `size` messages (user, assistant, ...) on one branch. */
async function seedThread(
  db: Client,
  userId: string,
  kinds: Awaited<ReturnType<typeof templates>>,
  options: { key: string; title: string; size: number; at: Date },
): Promise<SeededChat> {
  const chatId = crypto.randomUUID();
  const ids = Array.from({ length: options.size }, () => crypto.randomUUID());
  const endMarker = `END-${options.key}-${chatId.slice(0, 6)}`;
  await db.query(
    `insert into chat (id, user_id, title, model_id, effort, last_message_at, created_at)
     values ($1, $2, $3, 'claude-opus-5-5', 'medium', $4, $4)`,
    [chatId, userId, options.title, options.at],
  );
  const roles: string[] = [];
  const parts: string[] = [];
  const metadata: (string | null)[] = [];
  for (const [index] of ids.entries()) {
    const seed = hash(`${options.key}:${index}`);
    const last = index === ids.length - 1;
    const marker = last ? endMarker : `[${options.key}#${index}]`;
    if (index % 2 === 0) {
      roles.push("user");
      parts.push(
        JSON.stringify([{ type: "text", text: question(seed, marker) }]),
      );
      metadata.push(null);
    } else {
      const built = assistantParts(kinds, seed, index, marker);
      roles.push("assistant");
      parts.push(JSON.stringify(built.parts));
      metadata.push(built.metadata ? JSON.stringify(built.metadata) : null);
    }
  }
  // One statement per thread; created_at a second apart, in order.
  await db.query(
    `insert into message (id, chat_id, parent_id, role, parts, metadata, status, created_at)
     select t.id, $1, t.parent, t.role, t.parts::jsonb, t.metadata::jsonb, 'completed',
            $2::timestamptz - make_interval(secs => $3 - t.n)
     from unnest($4::uuid[], $5::uuid[], $6::text[], $7::text[], $8::text[])
          with ordinality as t(id, parent, role, parts, metadata, n)`,
    [
      chatId,
      options.at,
      ids.length,
      ids,
      ids.map((_, index) => ids[index - 1] ?? null),
      roles,
      parts,
      metadata,
    ],
  );
  await db.query(
    "update chat set selected_leaf_id = $1, last_read_at = now() + interval '1 day' where id = $2",
    [ids.at(-1), chatId],
  );
  return {
    id: chatId,
    title: options.title,
    size: options.size,
    messageIds: ids,
    endMarker,
  };
}

/** Credits for the run's turns, so no scenario is refused for them. */
async function grantCredits(db: Client, userId: string) {
  await db.query(
    "insert into credit_grant (user_id, kind, amount_micros, note) values ($1, 'admin', $2, 'perf harness')",
    [userId, 100_000 * 1_000_000],
  );
}

/** The chats the scenarios use, by key. */
const MAIN_THREADS = [
  // Every switch starts from this small chat.
  { key: "pivot", size: 2 },
  { key: "t4", size: 4 },
  { key: "t30", size: 30 },
  { key: "t200", size: 200 },
  { key: "t1000", size: 1000 },
  // Streaming grows its thread: its own copy.
  { key: "stream200", size: 200 },
  // For the memory scenario's walk through ten chats.
  ...Array.from({ length: 6 }, (_, index) => ({
    key: `walk${index}`,
    size: 30,
  })),
] as const;

const SIDEBAR_TOTAL = 3000;

export async function seed(db: Client, baseURL: string): Promise<Seed> {
  const main = await signIn(db, baseURL, "perf");
  await grantCredits(db, main.userId);
  const kinds = await templates(db, main);
  const now = Date.now();
  const chats: Record<string, SeededChat> = {};
  for (const [index, thread] of MAIN_THREADS.entries()) {
    chats[thread.key] = await seedThread(db, main.userId, kinds, {
      key: thread.key,
      title: `Perf ${thread.key}`,
      size: thread.size,
      at: new Date(now - (index + 1) * 60_000),
    });
  }

  // The sidebar at scale: 3,000 chats with titles only (spread over the
  // groups: today, yesterday, the week, the month, older), and a handful
  // with messages.
  const sidebar = await signIn(db, baseURL, "perf-sidebar");
  await grantCredits(db, sidebar.userId);
  await db.query(
    `insert into chat (id, user_id, title, model_id, effort, last_message_at, created_at, last_read_at)
     select gen_random_uuid(), $1, 'Sidebar chat ' || n, 'claude-opus-5-5', 'medium',
            now() - make_interval(mins => n * 40), now() - make_interval(mins => n * 40),
            now() + interval '1 day'
     from generate_series(1, $2) as n`,
    [sidebar.userId, SIDEBAR_TOTAL - 5],
  );
  const sidebarChats: Record<string, SeededChat> = {};
  for (let index = 0; index < 5; index++) {
    sidebarChats[`s${index}`] = await seedThread(db, sidebar.userId, kinds, {
      key: `s${index}`,
      title: `Sidebar thread ${index}`,
      size: 30,
      at: new Date(now - index * 30_000),
    });
  }
  const result: Seed = {
    createdAt: new Date().toISOString(),
    main: { ...main, chats },
    sidebar: { ...sidebar, chats: sidebarChats, total: SIDEBAR_TOTAL },
  };
  mkdirSync("perf/.tmp", { recursive: true });
  writeFileSync(SEED_FILE, JSON.stringify(result, null, 2));
  return result;
}

export function readSeed(): Seed {
  return JSON.parse(readFileSync(SEED_FILE, "utf8")) as Seed;
}
