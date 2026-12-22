"use server";

import { z } from "zod";
import type { MessageKey } from "@/i18n/keys";
import { trackFeature } from "@/lib/analytics/server";
import { ActionError, type ActionResult, runAction } from "@/lib/auth/action";
import { MAX_MEMORY_ENTRY_CHARS } from "./limits";
import {
  deleteAllMemories,
  deleteMemory,
  getMemory,
  type MemoryEntry,
  MemoryRefusal,
  type MemoryRefusalCode,
  type SaveMemoryResult,
  saveMemory,
  setMemoryEnabled,
} from "./store";

/*
 * Server actions for the user's own saved memories (`/settings/memory`,
 * and the forget approval card's lookup). The user is the session's, never
 * the client's. Writes go through the store, under the same per-user lock
 * and caps as the tools; an entry the user writes has no source chat.
 *
 * Another user's ref, a malformed one and a missing one are the same 404:
 * a ref is only ever looked up together with the session's user id.
 */

const RATE = { name: "memory", window: 60, max: 60 } as const;

/** A ref as the client sends it; anything else is simply not found. */
const ref = z.string().max(40);

/**
 * The entry as typed. The store normalizes it and checks the limits again
 * (the authority); this only bounds what is sent. Whitespace collapses, so
 * the raw text may be longer than the stored entry. (The page never sends
 * more than it would store, so this has no words of its own.)
 */
const content = z.string().max(MAX_MEMORY_ENTRY_CHARS * 4);

/** The page sends no empty entry, so `empty` has no words of its own. */
const REFUSAL_KEYS = {
  empty: "errors.checkForm",
  "too-long": "settings.memory.errors.tooLong",
  "full-entries": "settings.memory.errors.full",
  "full-tokens": "settings.memory.errors.full",
  "not-found": "settings.memory.errors.notFound",
} as const satisfies Record<MemoryRefusalCode, MessageKey>;

/** A store refusal as the user's words (404 for a missing entry). */
async function refusalsAsErrors<T>(work: () => Promise<T>): Promise<T> {
  try {
    return await work();
  } catch (error) {
    if (error instanceof MemoryRefusal) {
      throw new ActionError(
        error.code === "not-found" ? 404 : 400,
        REFUSAL_KEYS[error.code],
        { max: MAX_MEMORY_ENTRY_CHARS },
      );
    }
    throw error;
  }
}

/** Add an entry by hand. */
export async function addMemoryAction(
  input: unknown,
): Promise<ActionResult<SaveMemoryResult>> {
  return runAction(
    z.object({ content }),
    input,
    async (data, user) => {
      const saved = await refusalsAsErrors(() =>
        saveMemory({
          userId: user.id,
          content: data.content,
          sourceChatId: null,
        }),
      );
      trackFeature(user.id, "memory");
      return saved;
    },
    { rateLimit: RATE },
  );
}

/** Rewrite the entry `ref` (it keeps its place in the list). */
export async function editMemoryAction(
  input: unknown,
): Promise<ActionResult<SaveMemoryResult>> {
  return runAction(
    z.object({ ref, content }),
    input,
    (data, user) =>
      refusalsAsErrors(() =>
        saveMemory({
          userId: user.id,
          content: data.content,
          replaces: data.ref,
          sourceChatId: null,
        }),
      ),
    { rateLimit: RATE },
  );
}

/** Delete the entry `ref`. */
export async function deleteMemoryAction(
  input: unknown,
): Promise<ActionResult<null>> {
  return runAction(
    z.object({ ref }),
    input,
    async (data, user) => {
      await refusalsAsErrors(() =>
        deleteMemory({ userId: user.id, ref: data.ref }),
      );
      return null;
    },
    { rateLimit: RATE },
  );
}

/** Delete every entry. */
export async function deleteAllMemoriesAction(
  input: unknown,
): Promise<ActionResult<{ deleted: number }>> {
  return runAction(
    z.object({}),
    input,
    (_data, user) => deleteAllMemories(user.id),
    { rateLimit: RATE },
  );
}

/** Turn memory on or off for new messages. */
export async function setMemoryEnabledAction(
  input: unknown,
): Promise<ActionResult<{ enabled: boolean }>> {
  return runAction(
    z.object({ enabled: z.boolean() }),
    input,
    async (data, user) => {
      await setMemoryEnabled(user.id, data.enabled);
      return { enabled: data.enabled };
    },
    { rateLimit: RATE },
  );
}

/**
 * The text of the entry `ref`, for the forget approval card: looked up for
 * the signed-in user, never taken from the model's input (a page the model
 * read could word it misleadingly).
 */
export async function readMemoryAction(
  input: unknown,
): Promise<ActionResult<MemoryEntry>> {
  return runAction(
    z.object({ ref }),
    input,
    async (data, user) => {
      const entry = await getMemory(user.id, data.ref);
      if (!entry) {
        throw new ActionError(404, "settings.memory.errors.notFound");
      }
      return entry;
    },
    { rateLimit: { name: "memory-read", window: 60, max: 120 } },
  );
}
