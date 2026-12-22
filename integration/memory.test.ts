import { and, eq } from "drizzle-orm";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { closeDb, db } from "@/db/client";
import { user } from "@/db/schema/auth";
import { chat, toolEffect } from "@/db/schema/chat";
import { userSetting } from "@/db/schema/connection";
import { memory } from "@/db/schema/memory";
import {
  getToolPermissionMode,
  setToolPermissionMode,
} from "@/lib/connections/permission";
import {
  estimateMemoryTokens,
  MAX_MEMORY_ENTRIES,
  MAX_MEMORY_TOKENS,
} from "@/lib/memory/limits";
import {
  deleteAllMemories,
  deleteMemory,
  getMemory,
  getMemoryOverview,
  isMemoryEnabled,
  listMemories,
  MemoryRefusal,
  saveMemory,
  setMemoryEnabled,
} from "@/lib/memory/store";
import { deleteUsersAndCalls, uniqueEmail } from "./auth-harness";

/*
 * Saved memories (`src/lib/memory/store.ts`) against the real database:
 * caps that hold under parallel writes (the per-user advisory lock),
 * exactly-once writes per tool call id (`tool_effect` in the same
 * transaction), stable positions, owners, and cascades.
 */

const created: string[] = [];

async function createUser(label: string): Promise<string> {
  const [row] = await db
    .insert(user)
    .values({
      name: `Memory ${label}`,
      email: uniqueEmail(label),
      emailVerified: true,
    })
    .returning({ id: user.id });
  if (!row) {
    throw new Error("no user");
  }
  created.push(row.id);
  return row.id;
}

const save = (userId: string, content: string, extra = {}) =>
  saveMemory({ userId, content, sourceChatId: null, ...extra });

afterAll(async () => {
  await deleteUsersAndCalls(created);
  await closeDb();
});

describe("memory store", () => {
  let alice: string;
  let bob: string;

  beforeAll(async () => {
    alice = await createUser("memory-alice");
    bob = await createUser("memory-bob");
  });

  it("is on by default, and follows the setting", async () => {
    expect(await isMemoryEnabled(alice)).toBe(true);
    await db.insert(userSetting).values({ userId: bob, memoryEnabled: false });
    expect(await isMemoryEnabled(bob)).toBe(false);
    await db.delete(userSetting).where(eq(userSetting.userId, bob));
  });

  it("normalizes, gives a six-character ref, and never duplicates", async () => {
    const first = await save(alice, "  Works in Go.\n ");
    expect(first).toEqual({
      saved: true,
      id: expect.stringMatching(/^[a-z0-9]{6}$/),
      replaced: false,
    });
    const again = await save(alice, "Works   in Go.");
    expect(again.id).toBe(first.id);
    expect(await listMemories(alice)).toEqual([
      { ref: first.id, content: "Works in Go." },
    ]);
    const [row] = await db
      .select({ tokens: memory.tokenEstimate })
      .from(memory)
      .where(eq(memory.userId, alice));
    expect(row?.tokens).toBe(estimateMemoryTokens("Works in Go."));
    await expect(save(alice, " \n\t ")).rejects.toThrow(MemoryRefusal);
  });

  it("replaces in place: same position, new content", async () => {
    const second = await save(alice, "Prefers short answers.");
    const third = await save(alice, "Lives in Dhaka.");
    const before = await listMemories(alice);
    expect(before.map((entry) => entry.ref).slice(-2)).toEqual([
      second.id,
      third.id,
    ]);
    const replaced = await save(alice, "Prefers very short answers.", {
      replaces: second.id,
    });
    expect(replaced).toEqual({ saved: true, id: second.id, replaced: true });
    const after = await listMemories(alice);
    expect(after.map((entry) => entry.ref)).toEqual(
      before.map((entry) => entry.ref),
    );
    expect(after.find((entry) => entry.ref === second.id)?.content).toBe(
      "Prefers very short answers.",
    );
  });

  it("treats another user's ref exactly like a missing one", async () => {
    const [mine] = await listMemories(alice);
    if (!mine) {
      throw new Error("no entry");
    }
    const missing = `No saved memory has the id "${mine.ref}".`;
    await expect(deleteMemory({ userId: bob, ref: mine.ref })).rejects.toThrow(
      missing,
    );
    await expect(
      save(bob, "Something else.", { replaces: mine.ref }),
    ).rejects.toThrow(missing);
    await expect(deleteMemory({ userId: bob, ref: "zzzzzz" })).rejects.toThrow(
      'No saved memory has the id "zzzzzz".',
    );
    expect(await listMemories(bob)).toEqual([]);
    expect((await listMemories(alice)).map((entry) => entry.ref)).toContain(
      mine.ref,
    );
  });

  it("deletes by ref and returns what the entry said", async () => {
    const entry = await save(alice, "Temporary fact.");
    expect(await deleteMemory({ userId: alice, ref: entry.id })).toEqual({
      deleted: true,
      id: entry.id,
      content: "Temporary fact.",
    });
    expect(
      (await listMemories(alice)).some((row) => row.ref === entry.id),
    ).toBe(false);
  });

  it("writes once per tool call id and returns the same result", async () => {
    const effectKey = `saveMemory:call_${crypto.randomUUID()}`;
    const [first, second] = await Promise.all([
      save(alice, "Uses Neovim.", { effectKey }),
      save(alice, "Uses Neovim.", { effectKey }),
    ]);
    expect(second).toEqual(first);
    // A repeat with other content (a replayed step never has any) still
    // returns the recorded result and changes nothing.
    expect(await save(alice, "Uses Emacs.", { effectKey })).toEqual(first);
    const rows = await db
      .select({ ref: memory.ref })
      .from(memory)
      .where(and(eq(memory.userId, alice), eq(memory.content, "Uses Emacs.")));
    expect(rows).toEqual([]);
    const [effect] = await db
      .select()
      .from(toolEffect)
      .where(eq(toolEffect.key, effectKey));
    expect(effect).toMatchObject({
      userId: alice,
      toolName: "saveMemory",
      status: "done",
      result: first,
    });

    const deleteKey = `deleteMemory:call_${crypto.randomUUID()}`;
    const removed = await deleteMemory({
      userId: alice,
      ref: first.id,
      effectKey: deleteKey,
    });
    // The entry is gone; the repeat returns the first result, not "missing".
    expect(
      await deleteMemory({
        userId: alice,
        ref: first.id,
        effectKey: deleteKey,
      }),
    ).toEqual(removed);
  });
});

describe("memory caps under parallel saves", () => {
  it("never exceeds the entry cap", async () => {
    const carol = await createUser("memory-carol");
    await db.insert(memory).values(
      Array.from({ length: MAX_MEMORY_ENTRIES - 3 }, (_, index) => ({
        userId: carol,
        ref: `e${String(index).padStart(5, "0")}`,
        content: `Fact ${index}.`,
        tokenEstimate: 1,
      })),
    );
    const results = await Promise.allSettled(
      Array.from({ length: 10 }, (_, index) =>
        save(carol, `Parallel fact ${index}.`),
      ),
    );
    const saved = results.filter((result) => result.status === "fulfilled");
    const refused = results.filter((result) => result.status === "rejected");
    expect(saved).toHaveLength(3);
    expect(refused).toHaveLength(7);
    for (const result of refused) {
      expect(String((result as PromiseRejectedResult).reason)).toContain(
        `Memory is full (${MAX_MEMORY_ENTRIES} entries).`,
      );
    }
    expect(await listMemories(carol)).toHaveLength(MAX_MEMORY_ENTRIES);
  });

  it("never exceeds the token budget", async () => {
    const dave = await createUser("memory-dave");
    // Each entry: 97 Bengali code points (a token each) and 3 digits.
    const entry = (index: number) =>
      `${"ক".repeat(97)}${String(index).padStart(3, "0")}`;
    const each = estimateMemoryTokens(entry(0));
    const results = await Promise.allSettled(
      Array.from({ length: 30 }, (_, index) => save(dave, entry(index))),
    );
    const fits = Math.floor(MAX_MEMORY_TOKENS / each);
    expect(
      results.filter((result) => result.status === "fulfilled"),
    ).toHaveLength(fits);
    const total = (
      await db
        .select({ tokens: memory.tokenEstimate })
        .from(memory)
        .where(eq(memory.userId, dave))
    ).reduce((all, row) => all + row.tokens, 0);
    expect(total).toBeLessThanOrEqual(MAX_MEMORY_TOKENS);
    const refusal = results.find((result) => result.status === "rejected");
    expect(String((refusal as PromiseRejectedResult).reason)).toContain(
      "Memory is full: this entry does not fit in the space left.",
    );
  });
});

describe("memory cascades", () => {
  it("sets the source chat to null when the chat goes, and goes with the user", async () => {
    const erin = await createUser("memory-erin");
    const chatId = crypto.randomUUID();
    await db.insert(chat).values({
      id: chatId,
      userId: erin,
      modelId: "claude-opus-5-6",
      effort: "medium",
    });
    const entry = await saveMemory({
      userId: erin,
      content: "Saved from a chat.",
      sourceChatId: chatId,
    });
    await db.delete(chat).where(eq(chat.id, chatId));
    const [row] = await db
      .select({ source: memory.sourceChatId })
      .from(memory)
      .where(and(eq(memory.userId, erin), eq(memory.ref, entry.id)));
    expect(row).toEqual({ source: null });

    await db.delete(user).where(eq(user.id, erin));
    expect(
      await db.select().from(memory).where(eq(memory.userId, erin)),
    ).toEqual([]);
  });
});

describe("the settings page's store", () => {
  it("refuses with a code the page can word", async () => {
    const frank = await createUser("memory-frank");
    const refusal = (work: Promise<unknown>) =>
      work.then(
        () => null,
        (error: unknown) =>
          error instanceof MemoryRefusal ? error.code : "other",
      );
    expect(await refusal(save(frank, "   "))).toBe("empty");
    expect(await refusal(save(frank, "x".repeat(501)))).toBe("too-long");
    expect(await refusal(deleteMemory({ userId: frank, ref: "zzzzzz" }))).toBe(
      "not-found",
    );
    expect(
      await refusal(save(frank, "Anything.", { replaces: "zzzzzz" })),
    ).toBe("not-found");
  });

  it("lists with dates and usage, reads one entry by ref for its owner only", async () => {
    const gina = await createUser("memory-gina");
    const hal = await createUser("memory-hal");
    const first = await save(gina, "Works in Go.");
    await save(gina, "আমি ঢাকায় থাকি।");
    const overview = await getMemoryOverview(gina);
    expect(overview.enabled).toBe(true);
    expect(overview.entries.map((entry) => entry.content)).toEqual([
      "Works in Go.",
      "আমি ঢাকায় থাকি।",
    ]);
    expect(overview.entries[0]?.createdAt).toBeInstanceOf(Date);
    expect(overview.usage).toEqual({
      entries: 2,
      tokens:
        estimateMemoryTokens("Works in Go.") +
        estimateMemoryTokens("আমি ঢাকায় থাকি।"),
    });
    expect(await getMemory(gina, first.id)).toEqual({
      ref: first.id,
      content: "Works in Go.",
    });
    expect(await getMemory(hal, first.id)).toBeNull();
    expect(await getMemory(gina, "zzzzzz")).toBeNull();
  });

  it("deletes all of one user's entries, no one else's", async () => {
    const ivy = await createUser("memory-ivy");
    const jon = await createUser("memory-jon");
    await save(ivy, "One.");
    await save(ivy, "Two.");
    await save(jon, "Mine.");
    expect(await deleteAllMemories(ivy)).toEqual({ deleted: 2 });
    expect(await listMemories(ivy)).toEqual([]);
    expect(await listMemories(jon)).toHaveLength(1);
    expect(await deleteAllMemories(ivy)).toEqual({ deleted: 0 });
  });

  it("switches memory without touching the permission mode", async () => {
    const kim = await createUser("memory-kim");
    await setMemoryEnabled(kim, false);
    expect(await isMemoryEnabled(kim)).toBe(false);
    await setToolPermissionMode(kim, "bypass");
    await setMemoryEnabled(kim, true);
    expect(await isMemoryEnabled(kim)).toBe(true);
    expect(await getToolPermissionMode(kim)).toBe("bypass");
    await setMemoryEnabled(kim, false);
    expect(await getToolPermissionMode(kim)).toBe("bypass");
    expect(await isMemoryEnabled(kim)).toBe(false);
  });
});
