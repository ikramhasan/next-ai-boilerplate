import "server-only";
import { and, asc, count, eq, ne, sql } from "drizzle-orm";
import { db } from "@/db/client";
import { toolEffect } from "@/db/schema/chat";
import { userSetting } from "@/db/schema/connection";
import { memory } from "@/db/schema/memory";
import {
  estimateMemoryTokens,
  MAX_MEMORY_ENTRIES,
  MAX_MEMORY_ENTRY_CHARS,
  MAX_MEMORY_TOKENS,
  memoryContentLength,
  normalizeMemoryContent,
} from "./limits";

/*
 * A user's saved memories in Postgres. Every query filters by the user id
 * it is given (the session's or the run owner's, never the model's or the
 * client's): another user's ref looks exactly like a missing one.
 *
 * Each write is one transaction that first takes a per-user advisory lock,
 * so parallel runs cannot each pass a cap and together exceed it. A write
 * made for a tool call is also idempotent on its key (`tool_effect`, in the
 * same transaction): a step that runs twice changes memory once and returns
 * the first result both times.
 */

type Transaction = Parameters<Parameters<typeof db.transaction>[0]>[0];

/** Why a write was refused (`MemoryRefusal.code`), for the UI's words. */
export type MemoryRefusalCode =
  | "empty"
  | "too-long"
  | "full-entries"
  | "full-tokens"
  | "not-found";

/**
 * A write refused for a reason the model (or the user) should read. The
 * message is English for the model (a tool's failure); the page words it
 * from `code` in the viewer's language.
 */
export class MemoryRefusal extends Error {
  readonly code: MemoryRefusalCode;
  constructor(code: MemoryRefusalCode, message: string) {
    super(message);
    this.name = "MemoryRefusal";
    this.code = code;
  }
}

export interface MemoryEntry {
  ref: string;
  content: string;
}

/** The user's entries in snapshot order (`created_at`, then `ref`). */
export async function listMemories(userId: string): Promise<MemoryEntry[]> {
  return db
    .select({ ref: memory.ref, content: memory.content })
    .from(memory)
    .where(eq(memory.userId, userId))
    .orderBy(asc(memory.createdAt), asc(memory.ref));
}

/** Whether memory is on for the user (a missing setting means on). */
export async function isMemoryEnabled(userId: string): Promise<boolean> {
  const [row] = await db
    .select({ enabled: userSetting.memoryEnabled })
    .from(userSetting)
    .where(eq(userSetting.userId, userId));
  return row?.enabled ?? true;
}

async function lockUserMemory(tx: Transaction, userId: string) {
  await tx.execute(
    sql`select pg_advisory_xact_lock(hashtextextended(${`memory:${userId}`}, 0))`,
  );
}

/** The recorded result of a finished write with this key, if any. */
async function recordedResult<Result>(
  tx: Transaction,
  userId: string,
  key: string | undefined,
): Promise<Result | undefined> {
  if (key === undefined) {
    return;
  }
  const [row] = await tx
    .select({ result: toolEffect.result })
    .from(toolEffect)
    .where(
      and(
        eq(toolEffect.key, key),
        eq(toolEffect.userId, userId),
        eq(toolEffect.status, "done"),
      ),
    );
  return row ? (row.result as Result) : undefined;
}

async function recordResult(
  tx: Transaction,
  input: { userId: string; key: string | undefined; toolName: string },
  result: unknown,
) {
  if (input.key === undefined) {
    return;
  }
  await tx.insert(toolEffect).values({
    key: input.key,
    userId: input.userId,
    toolName: input.toolName,
    status: "done",
    result,
  });
}

const REF_ALPHABET = "abcdefghijklmnopqrstuvwxyz0123456789";
const REF_LENGTH = 6;

/** Six random characters of `[a-z0-9]`, without modulo bias. */
function randomRef(): string {
  let ref = "";
  while (ref.length < REF_LENGTH) {
    for (const byte of crypto.getRandomValues(new Uint8Array(REF_LENGTH))) {
      // 252 = 7 × 36: higher bytes would favour the first characters.
      if (byte < 252 && ref.length < REF_LENGTH) {
        ref += REF_ALPHABET[byte % REF_ALPHABET.length];
      }
    }
  }
  return ref;
}

/** A ref the user does not have yet. Under the user's lock: no race. */
async function unusedRef(tx: Transaction, userId: string): Promise<string> {
  for (let attempt = 0; attempt < 20; attempt++) {
    const ref = randomRef();
    const [taken] = await tx
      .select({ ref: memory.ref })
      .from(memory)
      .where(and(eq(memory.userId, userId), eq(memory.ref, ref)));
    if (!taken) {
      return ref;
    }
  }
  throw new Error("Could not pick an unused memory ref.");
}

/** The entry as stored, or a refusal when it is empty or too long. */
function storedContent(raw: string): string {
  const content = normalizeMemoryContent(raw);
  if (content.length === 0) {
    throw new MemoryRefusal("empty", "The entry is empty.");
  }
  if (memoryContentLength(content) > MAX_MEMORY_ENTRY_CHARS) {
    throw new MemoryRefusal(
      "too-long",
      `The entry is longer than ${MAX_MEMORY_ENTRY_CHARS} characters. Save one short sentence.`,
    );
  }
  return content;
}

function notFound(ref: string): MemoryRefusal {
  return new MemoryRefusal("not-found", `No saved memory has the id "${ref}".`);
}

const TOKENS_FULL =
  "Memory is full: this entry does not fit in the space left. Delete or replace an entry first.";

async function usage(tx: Transaction, userId: string) {
  const [row] = await tx
    .select({
      entries: count(),
      tokens: sql<number>`coalesce(sum(${memory.tokenEstimate}), 0)::int`,
    })
    .from(memory)
    .where(eq(memory.userId, userId));
  return { entries: row?.entries ?? 0, tokens: Number(row?.tokens ?? 0) };
}

export interface SaveMemoryResult {
  saved: true;
  /** The entry's ref. */
  id: string;
  replaced: boolean;
}

/**
 * Save an entry, or replace the entry `replaces` names (its position in
 * the snapshot, `created_at`, stays). Saving content the user already has,
 * exactly, returns that entry instead of a duplicate.
 */
export async function saveMemory(input: {
  userId: string;
  content: string;
  replaces?: string | undefined;
  sourceChatId: string | null;
  /** `saveMemory:<toolCallId>` for a tool call (idempotent on it). */
  effectKey?: string;
}): Promise<SaveMemoryResult> {
  const content = storedContent(input.content);
  const tokens = estimateMemoryTokens(content);
  return db.transaction(async (tx) => {
    await lockUserMemory(tx, input.userId);
    const recorded = await recordedResult<SaveMemoryResult>(
      tx,
      input.userId,
      input.effectKey,
    );
    if (recorded) {
      return recorded;
    }
    const result =
      input.replaces === undefined
        ? await insertEntry(tx, input, content, tokens)
        : await replaceEntry(tx, input, input.replaces, content, tokens);
    await recordResult(
      tx,
      { userId: input.userId, key: input.effectKey, toolName: "saveMemory" },
      result,
    );
    return result;
  });
}

async function sameContent(
  tx: Transaction,
  userId: string,
  content: string,
  exceptRef?: string,
) {
  const [row] = await tx
    .select({ ref: memory.ref })
    .from(memory)
    .where(
      and(
        eq(memory.userId, userId),
        eq(memory.content, content),
        exceptRef === undefined ? undefined : ne(memory.ref, exceptRef),
      ),
    );
  return row;
}

async function insertEntry(
  tx: Transaction,
  input: { userId: string; sourceChatId: string | null },
  content: string,
  tokens: number,
): Promise<SaveMemoryResult> {
  const existing = await sameContent(tx, input.userId, content);
  if (existing) {
    return { saved: true, id: existing.ref, replaced: false };
  }
  const used = await usage(tx, input.userId);
  if (used.entries >= MAX_MEMORY_ENTRIES) {
    throw new MemoryRefusal(
      "full-entries",
      `Memory is full (${MAX_MEMORY_ENTRIES} entries). Delete an entry, or replace one by passing its id as replaces.`,
    );
  }
  if (used.tokens + tokens > MAX_MEMORY_TOKENS) {
    throw new MemoryRefusal("full-tokens", TOKENS_FULL);
  }
  const ref = await unusedRef(tx, input.userId);
  await tx.insert(memory).values({
    userId: input.userId,
    ref,
    content,
    tokenEstimate: tokens,
    sourceChatId: input.sourceChatId,
  });
  return { saved: true, id: ref, replaced: false };
}

async function replaceEntry(
  tx: Transaction,
  input: { userId: string; sourceChatId: string | null },
  ref: string,
  content: string,
  tokens: number,
): Promise<SaveMemoryResult> {
  const [target] = await tx
    .select({ ref: memory.ref, tokenEstimate: memory.tokenEstimate })
    .from(memory)
    .where(and(eq(memory.userId, input.userId), eq(memory.ref, ref)));
  if (!target) {
    throw notFound(ref);
  }
  // Another entry says exactly this already: keep that one, drop the
  // replaced one (no duplicate).
  const existing = await sameContent(tx, input.userId, content, ref);
  if (existing) {
    await tx
      .delete(memory)
      .where(and(eq(memory.userId, input.userId), eq(memory.ref, ref)));
    return { saved: true, id: existing.ref, replaced: true };
  }
  const used = await usage(tx, input.userId);
  if (used.tokens - target.tokenEstimate + tokens > MAX_MEMORY_TOKENS) {
    throw new MemoryRefusal("full-tokens", TOKENS_FULL);
  }
  await tx
    .update(memory)
    .set({
      content,
      tokenEstimate: tokens,
      sourceChatId: input.sourceChatId,
    })
    .where(and(eq(memory.userId, input.userId), eq(memory.ref, ref)));
  return { saved: true, id: ref, replaced: true };
}

export interface DeleteMemoryResult {
  deleted: true;
  id: string;
  /** What the entry said. */
  content: string;
}

/** Delete the user's entry `ref`. */
export async function deleteMemory(input: {
  userId: string;
  ref: string;
  /** `deleteMemory:<toolCallId>` for a tool call (idempotent on it). */
  effectKey?: string;
}): Promise<DeleteMemoryResult> {
  return db.transaction(async (tx) => {
    await lockUserMemory(tx, input.userId);
    const recorded = await recordedResult<DeleteMemoryResult>(
      tx,
      input.userId,
      input.effectKey,
    );
    if (recorded) {
      return recorded;
    }
    const [row] = await tx
      .delete(memory)
      .where(and(eq(memory.userId, input.userId), eq(memory.ref, input.ref)))
      .returning({ content: memory.content });
    if (!row) {
      throw notFound(input.ref);
    }
    const result: DeleteMemoryResult = {
      deleted: true,
      id: input.ref,
      content: row.content,
    };
    await recordResult(
      tx,
      { userId: input.userId, key: input.effectKey, toolName: "deleteMemory" },
      result,
    );
    return result;
  });
}

// --- The settings page ---------------------------------------------------------

/** An entry as the settings page lists it. */
export interface MemoryListEntry extends MemoryEntry {
  createdAt: Date;
  updatedAt: Date;
}

/** How full memory is, against `MAX_MEMORY_ENTRIES` and `MAX_MEMORY_TOKENS`. */
export interface MemoryUsage {
  entries: number;
  /** Estimated tokens (`estimateMemoryTokens`, summed). */
  tokens: number;
}

/** What the settings page shows: the switch, the entries and their usage. */
export interface MemoryOverview {
  enabled: boolean;
  /** Snapshot order (`created_at`, then `ref`): an edit keeps its place. */
  entries: MemoryListEntry[];
  usage: MemoryUsage;
}

export async function getMemoryOverview(
  userId: string,
): Promise<MemoryOverview> {
  const [enabled, rows] = await Promise.all([
    isMemoryEnabled(userId),
    db
      .select({
        ref: memory.ref,
        content: memory.content,
        tokenEstimate: memory.tokenEstimate,
        createdAt: memory.createdAt,
        updatedAt: memory.updatedAt,
      })
      .from(memory)
      .where(eq(memory.userId, userId))
      .orderBy(asc(memory.createdAt), asc(memory.ref)),
  ]);
  return {
    enabled,
    entries: rows.map(({ tokenEstimate: _, ...entry }) => entry),
    usage: {
      entries: rows.length,
      tokens: rows.reduce((sum, row) => sum + row.tokenEstimate, 0),
    },
  };
}

/** The user's entry `ref`, or null (missing and someone else's alike). */
export async function getMemory(
  userId: string,
  ref: string,
): Promise<MemoryEntry | null> {
  const [row] = await db
    .select({ ref: memory.ref, content: memory.content })
    .from(memory)
    .where(and(eq(memory.userId, userId), eq(memory.ref, ref)));
  return row ?? null;
}

/** Delete every entry of the user, under the same lock as the tools. */
export async function deleteAllMemories(
  userId: string,
): Promise<{ deleted: number }> {
  return db.transaction(async (tx) => {
    await lockUserMemory(tx, userId);
    const rows = await tx
      .delete(memory)
      .where(eq(memory.userId, userId))
      .returning({ ref: memory.ref });
    return { deleted: rows.length };
  });
}

/**
 * Turn memory on or off for the user's new turns (a turn fixes it when it
 * starts: `ChatTurnInput.memory`). Leaves the other settings in the row
 * (`tool_permission_mode`) as they are.
 */
export async function setMemoryEnabled(
  userId: string,
  enabled: boolean,
): Promise<void> {
  await db
    .insert(userSetting)
    .values({ userId, memoryEnabled: enabled })
    .onConflictDoUpdate({
      target: userSetting.userId,
      set: { memoryEnabled: enabled, updatedAt: sql`now()` },
    });
}
