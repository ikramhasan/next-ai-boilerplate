import { execFile } from "node:child_process";
import { promisify } from "node:util";
import { eq } from "drizzle-orm";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import { closeDb, db } from "@/db/client";
import { adminEvent } from "@/db/schema/admin";
import { user } from "@/db/schema/auth";
import { chat, message, modelCall, run } from "@/db/schema/chat";
import { messageFeedback } from "@/db/schema/feedback";
import {
  countAdminUserFeedback,
  listAdminFeedback,
} from "@/lib/admin/feedback";
import {
  type AdminFeedbackFilters,
  parseAdminFeedbackFilters,
} from "@/lib/admin/filters";
import {
  type AdminContext,
  NotAdminError,
  requireAdminApi,
} from "@/lib/auth/session";
import { unlockAdmin } from "./admin-unlock";
import {
  authFetch,
  clearRateLimits,
  createVerifiedUser,
  deleteUsersAndCalls,
  totp,
  uniqueEmail,
} from "./auth-harness";
import { setRequestHeaders } from "./next-headers-mock";

vi.mock("next/headers", () => import("./next-headers-mock"));
vi.mock("next/server", async (original) => ({
  ...(await original<typeof import("next/server")>()),
  connection: async () => undefined,
}));

// Sign-ups wait for Turnstile, Have I Been Pwned and scrypt.
vi.setConfig({ testTimeout: 90_000, hookTimeout: 180_000 });

/*
 * The admin feedback list (`src/lib/admin/feedback.ts`) against the real
 * database: only a full admin's context reads it; each filter; the up and
 * down totals under the filters; the model from the rated message's run;
 * nothing recorded in the audit log; and a deleted chat or account takes
 * its ratings with it. Every query is narrowed to this run's accounts
 * (the database is shared), by `q` (a token in their names) or `user`.
 */

const run$ = promisify(execFile);
const id = () => crypto.randomUUID();
/** In every seeded name, so `q` finds this run's ratings only. */
const TOKEN = `fbk${id().slice(0, 8)}`;
const at = (minutes: number) => new Date(Date.now() - (600 - minutes) * 60_000);

type Account = Awaited<ReturnType<typeof createVerifiedUser>>;

let adminAccount: Account;
let admin: AdminContext;
const owners: { id: string; name: string; email: string }[] = [];
/** Rated answers, oldest first. */
const rated: {
  messageId: string;
  userId: string;
  model: string | null;
}[] = [];

async function enableTwoFactor(account: Account): Promise<void> {
  const enable = await authFetch(account.browser, "/two-factor/enable", {
    body: { password: account.password },
  });
  expect(enable.status).toBe(200);
  const { totpURI } = (await enable.json()) as { totpURI: string };
  const secret = new URL(totpURI).searchParams.get("secret") ?? "";
  const verified = await authFetch(account.browser, "/two-factor/verify-totp", {
    body: { code: totp(secret) },
  });
  expect(verified.status).toBe(200);
}

async function createOwner(label: string) {
  const [row] = await db
    .insert(user)
    .values({
      name: `${label} ${TOKEN}`,
      email: uniqueEmail(`feedback-${label.toLowerCase()}`),
      emailVerified: true,
    })
    .returning({ id: user.id, name: user.name, email: user.email });
  if (!row) {
    throw new Error("no user");
  }
  owners.push(row);
  return row;
}

interface SeededAnswer {
  rating: "up" | "down";
  comment?: string;
  requested?: string;
  /** The model a call was served by (a fallback). */
  served?: string;
  noRun?: boolean;
}

/** One rated answer in `chatId`, after `parentId`; returns its id. */
async function seedAnswer(
  owner: { id: string },
  chatId: string,
  parentId: string | null,
  answer: SeededAnswer,
): Promise<string> {
  const minute = rated.length * 2;
  const question = id();
  const reply = id();
  await db.insert(message).values([
    {
      id: question,
      chatId,
      parentId,
      role: "user",
      status: "completed",
      parts: [{ type: "text", text: "A private question" }],
      createdAt: at(minute),
    },
    {
      id: reply,
      chatId,
      parentId: question,
      role: "assistant",
      status: "completed",
      parts: [{ type: "text", text: "A private answer" }],
      createdAt: at(minute + 1),
    },
  ]);
  let model: string | null = null;
  if (!answer.noRun) {
    const runId = `wrun_fbk_${id()}`;
    model = answer.requested ?? "claude-opus-5-6";
    await db.insert(run).values({
      id: runId,
      chatId,
      userId: owner.id,
      assistantMessageId: reply,
      userMessageId: question,
      trigger: "submit",
      requestedModelId: model,
      effort: "medium",
      status: "completed",
      startedAt: at(minute),
      finishedAt: at(minute + 1),
    });
    if (answer.served) {
      await db.insert(modelCall).values({
        runId,
        userId: owner.id,
        callKey: `${runId}:s1:0`,
        stepId: "s1",
        attempt: 0,
        kept: true,
        requestedModelId: model,
        servedModelId: answer.served,
        startedAt: at(minute),
      });
      model = answer.served;
    }
  }
  await db.insert(messageFeedback).values({
    messageId: reply,
    chatId,
    userId: owner.id,
    rating: answer.rating,
    comment: answer.comment ?? null,
    createdAt: at(minute + 1),
  });
  rated.push({ messageId: reply, userId: owner.id, model });
  return reply;
}

/** A chat of `owner` with one rated answer per entry, in order. */
async function seedChat(
  owner: { id: string },
  answers: SeededAnswer[],
): Promise<string> {
  const chatId = id();
  await db.insert(chat).values({
    id: chatId,
    userId: owner.id,
    title: "Secret plans for the merger",
    modelId: "claude-opus-5-6",
    effort: "medium",
    lastMessageAt: at(0),
  });
  let parentId: string | null = null;
  for (const answer of answers) {
    parentId = await seedAnswer(owner, chatId, parentId, answer);
  }
  return chatId;
}

let ann: Awaited<ReturnType<typeof createOwner>>;
let bob: Awaited<ReturnType<typeof createOwner>>;
let carl: Awaited<ReturnType<typeof createOwner>>;
let carlChat: string;

beforeAll(async () => {
  await clearRateLimits();
  adminAccount = await createVerifiedUser("feedback-admin");
  await clearRateLimits();
  await enableTwoFactor(adminAccount);
  await run$(process.execPath, [
    "scripts/admin.mts",
    "grant",
    adminAccount.email,
  ]);
  setRequestHeaders(
    adminAccount.browser.headers({
      "x-app-peer-ip": "203.0.113.9",
      "user-agent": "admin-feedback-itest",
    }),
  );
  await unlockAdmin(adminAccount.id);
  admin = await requireAdminApi();
  ann = await createOwner("Ann");
  bob = await createOwner("Bob");
  carl = await createOwner("Carl");
  await seedChat(ann, [
    { rating: "up" },
    { rating: "down", comment: "Too long", served: "claude-sonnet-5-6" },
    { rating: "up", comment: "Spot on 👍" },
  ]);
  await seedChat(bob, [
    { rating: "down", noRun: true },
    { rating: "down", comment: "Wrong numbers", requested: "claude-old-1" },
  ]);
  carlChat = await seedChat(carl, [{ rating: "up", comment: "Nice" }]);
});

afterAll(async () => {
  await deleteUsersAndCalls([
    ...owners.map((owner) => owner.id),
    adminAccount.id,
  ]);
  await clearRateLimits();
  await closeDb();
});

function filters(input: Record<string, string> = {}): AdminFeedbackFilters {
  return parseAdminFeedbackFilters({ q: TOKEN, ...input });
}

describe("who may read", () => {
  it("refuses a context that is not an admin's", async () => {
    const forged = { user: admin.user, session: admin.session } as AdminContext;
    await expect(listAdminFeedback(forged, filters())).rejects.toBeInstanceOf(
      NotAdminError,
    );
    await expect(countAdminUserFeedback(forged, ann.id)).rejects.toBeInstanceOf(
      NotAdminError,
    );
  });
});

describe("the list", () => {
  it("shows every rating, newest first, with the user, the model and the ids, and nothing of the conversation", async () => {
    const list = await listAdminFeedback(admin, filters());
    expect(list.total).toBe(6);
    expect(list.totals).toEqual({ up: 3, down: 3 });
    expect(list.rows.map((row) => row.messageId)).toEqual(
      [...rated].reverse().map((entry) => entry.messageId),
    );
    expect(list.rows.find((row) => row.comment === "Too long")).toMatchObject({
      rating: "down",
      modelId: "claude-sonnet-5-6",
      user: { id: ann.id, name: ann.name, email: ann.email },
    });
    // The requested model when no call says otherwise; none without a run.
    for (const entry of rated) {
      expect(
        list.rows.find((row) => row.messageId === entry.messageId)?.modelId,
      ).toBe(entry.model);
    }
    expect(rated.some((entry) => entry.model === null)).toBe(true);
    // Rows carry the ids for the link and no title or message text.
    const text = JSON.stringify(list.rows);
    expect(text).not.toContain("Secret plans");
    expect(text).not.toContain("A private");
    for (const row of list.rows) {
      expect(Object.keys(row).sort()).toEqual([
        "chatId",
        "comment",
        "createdAt",
        "id",
        "messageId",
        "modelId",
        "rating",
        "updatedAt",
        "user",
      ]);
    }
  });

  it("records nothing in the audit log", async () => {
    await listAdminFeedback(admin, filters({ rating: "down" }));
    await countAdminUserFeedback(admin, ann.id);
    const rows = await db
      .select({ id: adminEvent.id })
      .from(adminEvent)
      .where(eq(adminEvent.actorUserId, admin.user.id));
    expect(rows).toEqual([]);
  });

  it("filters by rating, keeping both totals", async () => {
    const down = await listAdminFeedback(admin, filters({ rating: "down" }));
    expect(down.total).toBe(3);
    expect(down.rows.map((row) => row.rating)).toEqual([
      "down",
      "down",
      "down",
    ]);
    expect(down.totals).toEqual({ up: 3, down: 3 });
    const up = await listAdminFeedback(admin, filters({ rating: "up" }));
    expect(up.rows.map((row) => row.rating)).toEqual(["up", "up", "up"]);
  });

  it("filters to ratings with a note", async () => {
    const noted = await listAdminFeedback(admin, filters({ note: "1" }));
    expect(noted.rows.map((row) => row.comment).sort()).toEqual(
      ["Nice", "Spot on 👍", "Too long", "Wrong numbers"].sort(),
    );
    expect(noted.totals).toEqual({ up: 2, down: 2 });
    const both = await listAdminFeedback(
      admin,
      filters({ note: "1", rating: "down" }),
    );
    expect(both.total).toBe(2);
  });

  it("searches the user's name or email, literally", async () => {
    const byName = await listAdminFeedback(
      admin,
      parseAdminFeedbackFilters({ q: `bob ${TOKEN}` }),
    );
    expect(byName.rows.map((row) => row.user.id)).toEqual([bob.id, bob.id]);
    const byEmail = await listAdminFeedback(
      admin,
      parseAdminFeedbackFilters({ q: carl.email.toUpperCase() }),
    );
    expect(byEmail.rows.map((row) => row.user.id)).toEqual([carl.id]);
    // LIKE wildcards are taken literally.
    const wildcard = await listAdminFeedback(
      admin,
      parseAdminFeedbackFilters({
        q: `${TOKEN.slice(0, 3)}%${TOKEN.slice(4)}`,
      }),
    );
    expect(wildcard.total).toBe(0);
  });

  it("filters to one account and names it", async () => {
    const list = await listAdminFeedback(
      admin,
      parseAdminFeedbackFilters({ user: ann.id }),
    );
    expect(list.total).toBe(3);
    expect(list.totals).toEqual({ up: 2, down: 1 });
    expect(list.filterUser).toMatchObject({ id: ann.id, name: ann.name });
    const missing = await listAdminFeedback(
      admin,
      parseAdminFeedbackFilters({ user: id() }),
    );
    expect(missing).toMatchObject({ total: 0, rows: [], filterUser: null });
  });

  it("pages", async () => {
    const first = await listAdminFeedback(admin, filters({ pageSize: "4" }));
    expect(first.rows).toHaveLength(4);
    expect(first.pageCount).toBe(2);
    const second = await listAdminFeedback(
      admin,
      filters({ pageSize: "4", page: "2" }),
    );
    expect(second.rows).toHaveLength(2);
    expect([...first.rows, ...second.rows].map((row) => row.messageId)).toEqual(
      [...rated].reverse().map((entry) => entry.messageId),
    );
    const past = await listAdminFeedback(
      admin,
      filters({ pageSize: "4", page: "9" }),
    );
    expect(past).toMatchObject({ rows: [], total: 6 });
  });

  it("counts one account's ratings for their page", async () => {
    expect(await countAdminUserFeedback(admin, ann.id)).toEqual({
      up: 2,
      down: 1,
    });
    expect(await countAdminUserFeedback(admin, id())).toEqual({
      up: 0,
      down: 0,
    });
    expect(await countAdminUserFeedback(admin, "not-a-uuid")).toEqual({
      up: 0,
      down: 0,
    });
  });
});

describe("deletion", () => {
  it("drops the ratings of a deleted chat and of a deleted account", async () => {
    await db.delete(chat).where(eq(chat.id, carlChat));
    const afterChat = await listAdminFeedback(
      admin,
      parseAdminFeedbackFilters({ user: carl.id }),
    );
    expect(afterChat.total).toBe(0);
    await db.delete(user).where(eq(user.id, bob.id));
    const afterUser = await listAdminFeedback(admin, filters());
    expect(afterUser.rows.some((row) => row.user.id === bob.id)).toBe(false);
    expect(afterUser.totals).toEqual({ up: 2, down: 1 });
  });
});
