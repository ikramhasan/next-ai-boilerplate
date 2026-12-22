import { createHash } from "node:crypto";
import { eq, sql } from "drizzle-orm";
import sharp from "sharp";
import {
  afterAll,
  beforeAll,
  beforeEach,
  describe,
  expect,
  it,
  vi,
} from "vitest";
import { closeDb, db } from "@/db/client";
import { userBan } from "@/db/schema/admin";
import { attachment } from "@/db/schema/attachment";
import { user } from "@/db/schema/auth";
import { chat, message } from "@/db/schema/chat";
import { chatShare, chatShareRecipient } from "@/db/schema/share";
import { deleteChat, listChats } from "@/lib/ai/chat/data";
import { deleteAllUserAttachments } from "@/lib/attachments/store";
import { attachmentUrl } from "@/lib/attachments/url";
import { consumeRateLimit } from "@/lib/auth/rate-limit";
import { resolveShareAccess, type ShareViewer } from "@/lib/sharing/access";
import {
  MAX_INVITES_PER_REQUEST,
  MAX_SHARE_RECIPIENTS,
  SHARE_INVITES_PER_DAY,
} from "@/lib/sharing/limits";
import { shareUrl } from "@/lib/sharing/links";
import {
  getChatShare,
  inviteToShare,
  removeShareRecipient,
  ShareError,
  setSharePublic,
  stopSharing,
  updateShareSnapshot,
} from "@/lib/sharing/owner";
import type { SharedChat } from "@/lib/sharing/types";
import {
  countNewSharedWithMe,
  listSharedWithMe,
  loadSharedChat,
  markShareViewed,
} from "@/lib/sharing/viewer";
import { newAttachmentKey } from "@/lib/storage/keys";
import { putObject } from "@/lib/storage/s3";
import {
  BASE,
  type Browser,
  clearRateLimits,
  createVerifiedUser,
  deleteTestUsers,
  uniqueEmail,
  waitForEmail,
} from "./auth-harness";
import { setRequestHeaders } from "./next-headers-mock";

vi.mock("next/headers", () => import("./next-headers-mock"));

// Sign-up waits for Turnstile, Have I Been Pwned and scrypt.
vi.setConfig({ testTimeout: 60_000, hookTimeout: 120_000 });

/*
 * Sharing a chat against the real database, storage and Mailpit: the
 * owner's functions, the access rule, snapshots, the "shared with me" list
 * and the share-scoped image route. The owner is seeded directly; the two
 * viewers are real accounts with sessions (the image route reads the
 * session like a browser request).
 */

type Owner = { id: string; name: string; email: string };
type Viewer = { id: string; email: string; browser: Browser };

let owner: Owner;
/** Invited by address. */
let bob: Viewer;
/** Signed in, never invited. */
let carol: Viewer;

const asViewer = (who: Viewer | Owner): NonNullable<ShareViewer> => ({
  id: who.id,
  email: who.email,
  emailVerified: true,
});

const id = () => crypto.randomUUID();
const shareRoute = () =>
  import("@/app/api/share/[shareId]/attachments/[attachmentId]/route");

async function createOwner(): Promise<Owner> {
  const [row] = await db
    .insert(user)
    .values({
      name: "Ada Owner",
      email: uniqueEmail("share-owner"),
      emailVerified: true,
    })
    .returning();
  if (!row) {
    throw new Error("no user");
  }
  return { id: row.id, name: row.name, email: row.email };
}

/** A chat of `userId` with `texts` as alternating user/assistant messages. */
async function seedChat(
  userId: string,
  texts: string[],
  options: { title?: string; firstParts?: unknown[] } = {},
) {
  const chatId = id();
  await db.insert(chat).values({
    id: chatId,
    userId,
    title: options.title ?? "Trip planning",
    modelId: "claude-opus-5-6",
    effort: "medium",
  });
  const ids = await appendMessages(chatId, null, texts, options.firstParts);
  return { chatId, ids };
}

/** Append messages under `parentId` and select the last one. */
async function appendMessages(
  chatId: string,
  parentId: string | null,
  texts: string[],
  firstParts: unknown[] = [],
): Promise<string[]> {
  const ids: string[] = [];
  let parent = parentId;
  const start = Date.now();
  for (const [index, text] of texts.entries()) {
    const messageId = id();
    const role = ids.length % 2 === 0 ? "user" : "assistant";
    await db.insert(message).values({
      id: messageId,
      chatId,
      parentId: parent,
      role,
      parts: [...(index === 0 ? firstParts : []), { type: "text", text }],
      status: "completed",
      createdAt: new Date(start + index),
    });
    ids.push(messageId);
    parent = messageId;
  }
  if (parent) {
    await db
      .update(chat)
      .set({ selectedLeafId: parent })
      .where(eq(chat.id, chatId));
  }
  return ids;
}

async function refusal(work: Promise<unknown>): Promise<string> {
  try {
    await work;
  } catch (error) {
    if (error instanceof ShareError) {
      return error.code;
    }
    throw error;
  }
  return "no refusal";
}

const texts = (shared: SharedChat | null) =>
  shared?.messages.map((entry) =>
    entry.parts.map((part) => (part.type === "text" ? part.text : "")).join(""),
  );

beforeAll(async () => {
  await clearRateLimits();
  owner = await createOwner();
  const b = await createVerifiedUser("share-bob");
  const c = await createVerifiedUser("share-carol");
  bob = { id: b.id, email: b.email, browser: b.browser };
  carol = { id: c.id, email: c.email, browser: c.browser };
});

beforeEach(async () => {
  await clearRateLimits();
});

afterAll(async () => {
  await deleteAllUserAttachments(owner.id).catch(() => undefined);
  await deleteTestUsers();
  await clearRateLimits();
  await closeDb();
});

describe("owner functions", () => {
  it("treat someone else's chat exactly like a missing one", async () => {
    const { chatId } = await seedChat(owner.id, ["Hi", "Hello"]);
    const missing = id();
    for (const target of [chatId, missing, "not-a-uuid"]) {
      expect(await getChatShare(bob.id, target)).toBeNull();
      expect(
        await refusal(
          inviteToShare({ id: bob.id, name: "Bob", email: bob.email }, target, [
            carol.email,
          ]),
        ),
      ).toBe("not-found");
      expect(await refusal(setSharePublic(bob.id, target, true))).toBe(
        "not-found",
      );
      expect(await refusal(setSharePublic(bob.id, target, false))).toBe(
        "not-found",
      );
      expect(await refusal(updateShareSnapshot(bob.id, target))).toBe(
        "not-found",
      );
      expect(
        await refusal(removeShareRecipient(bob.id, target, carol.email)),
      ).toBe("not-found");
      expect(await stopSharing(bob.id, target)).toBe(false);
    }
    // Nothing was created for the owner's chat by those attempts.
    expect(await getChatShare(owner.id, chatId)).toEqual({ share: null });
  });

  it("refuse to share an empty chat or one with an answer being written", async () => {
    const empty = id();
    await db.insert(chat).values({
      id: empty,
      userId: owner.id,
      modelId: "claude-opus-5-6",
      effort: "medium",
    });
    expect(await refusal(setSharePublic(owner.id, empty, true))).toBe("empty");

    const { chatId } = await seedChat(owner.id, ["Hi", "Hello"]);
    await db
      .update(chat)
      .set({ activeRunId: "wrun_test_running" })
      .where(eq(chat.id, chatId));
    expect(await refusal(setSharePublic(owner.id, chatId, true))).toBe("busy");
    expect(await refusal(inviteToShare(owner, chatId, [carol.email]))).toBe(
      "busy",
    );
    expect(await getChatShare(owner.id, chatId)).toEqual({ share: null });

    // Shared before the run: the snapshot cannot move during it.
    await db.update(chat).set({ activeRunId: null }).where(eq(chat.id, chatId));
    await setSharePublic(owner.id, chatId, true);
    await db
      .update(chat)
      .set({ activeRunId: "wrun_test_running" })
      .where(eq(chat.id, chatId));
    expect(await refusal(updateShareSnapshot(owner.id, chatId))).toBe("busy");
    // Other changes to an existing share still work.
    expect(await setSharePublic(owner.id, chatId, false)).toMatchObject({
      isPublic: false,
    });
  });
});

describe("a restricted share", () => {
  let chatId: string;
  let shareId: string;

  beforeAll(async () => {
    ({ chatId } = await seedChat(owner.id, ["Plan a trip", "To Lisbon?"]));
    const before = Date.now();
    const result = await inviteToShare(owner, chatId, [
      `  ${bob.email.toUpperCase()} `,
      bob.email,
      owner.email.toUpperCase(),
    ]);
    shareId = result.share.shareId;
    expect(result.failed).toEqual([]);
    // The invitation reached Mailpit, with the link.
    const mail = await waitForEmail(bob.email, /shared a chat with you/, {
      after: before - 1000,
    });
    expect(mail.subject).toBe("Ada Owner shared a chat with you");
    expect(mail.text).toContain(shareUrl(shareId));
    expect(mail.text).toContain("“Trip planning”");
    expect(mail.text).toContain("with this email address");
  });

  it("is stored once per address, lower-cased, without the owner's own", async () => {
    const state = await getChatShare(owner.id, chatId);
    expect(state?.share).toMatchObject({
      shareId,
      url: `${BASE}/share/${shareId}`,
      isPublic: false,
      outdated: false,
      recipients: [{ email: bob.email.toLowerCase(), emailed: true }],
    });
    expect(shareId).toMatch(/^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-/);
  });

  it("is open to the invited address (any case) and the owner only", async () => {
    const invited = await loadSharedChat(shareId, asViewer(bob));
    expect(invited).toMatchObject({
      shareId,
      title: "Trip planning",
      access: "invited",
      sharedByName: "Ada Owner",
    });
    expect(texts(invited)).toEqual(["Plan a trip", "To Lisbon?"]);
    // Only the owner learns the chat's id (their "Open chat" link).
    expect(invited).not.toHaveProperty("chatId");
    expect((await loadSharedChat(shareId, asViewer(owner)))?.chatId).toBe(
      chatId,
    );
    expect(
      (
        await loadSharedChat(shareId.toUpperCase(), {
          ...asViewer(bob),
          email: bob.email.toUpperCase(),
        })
      )?.access,
    ).toBe("invited");
    expect((await loadSharedChat(shareId, asViewer(owner)))?.access).toBe(
      "owner",
    );

    expect(await loadSharedChat(shareId, asViewer(carol))).toBeNull();
    expect(await loadSharedChat(shareId, null)).toBeNull();
    // The right address, but not verified: not invited.
    expect(
      await loadSharedChat(shareId, { ...asViewer(bob), emailVerified: false }),
    ).toBeNull();
    expect(await loadSharedChat(id(), asViewer(bob))).toBeNull();
    expect(await loadSharedChat("nope", asViewer(bob))).toBeNull();
  });

  it("lists it under “shared with me” as new until opened", async () => {
    const [item] = (await listSharedWithMe(asViewer(bob))).filter(
      (entry) => entry.shareId === shareId,
    );
    expect(item).toMatchObject({
      title: "Trip planning",
      sharedByName: "Ada Owner",
      isNew: true,
    });
    expect(await countNewSharedWithMe(asViewer(bob))).toBeGreaterThanOrEqual(1);
    const newBefore = await countNewSharedWithMe(asViewer(bob));

    await markShareViewed(shareId, asViewer(carol));
    await markShareViewed(shareId, asViewer(owner));
    await markShareViewed(shareId, asViewer(bob));
    await markShareViewed(shareId, asViewer(bob));
    expect(await countNewSharedWithMe(asViewer(bob))).toBe(newBefore - 1);
    const [seen] = (await listSharedWithMe(asViewer(bob))).filter(
      (entry) => entry.shareId === shareId,
    );
    expect(seen?.isNew).toBe(false);

    expect(await listSharedWithMe(asViewer(carol))).toEqual([]);
    expect(await listSharedWithMe(null)).toEqual([]);
    expect(
      await listSharedWithMe({ ...asViewer(bob), emailVerified: false }),
    ).toEqual([]);
    // The owner's own shares are not "shared with me".
    expect(
      (await listSharedWithMe(asViewer(owner))).some(
        (entry) => entry.shareId === shareId,
      ),
    ).toBe(false);
  });

  it("does not show the owner when the viewer opened it by a public link", async () => {
    await setSharePublic(owner.id, chatId, true);
    const anonymous = await loadSharedChat(shareId, null);
    expect(anonymous).toMatchObject({ access: "public", sharedByName: null });
    expect((await loadSharedChat(shareId, asViewer(carol)))?.access).toBe(
      "public",
    );
    expect((await loadSharedChat(shareId, asViewer(bob)))?.access).toBe(
      "invited",
    );
    await setSharePublic(owner.id, chatId, false);
    expect(await loadSharedChat(shareId, null)).toBeNull();
  });

  it("stops being open to an address the owner removed", async () => {
    await removeShareRecipient(owner.id, chatId, bob.email.toUpperCase());
    expect(await loadSharedChat(shareId, asViewer(bob))).toBeNull();
    expect((await getChatShare(owner.id, chatId))?.share?.recipients).toEqual(
      [],
    );
    await inviteToShare(owner, chatId, [bob.email]);
    expect((await loadSharedChat(shareId, asViewer(bob)))?.access).toBe(
      "invited",
    );
  });
});

describe("the invitation's language", () => {
  const BN_SUBJECT = /আপনার সঙ্গে একটি চ্যাট শেয়ার করেছেন/;
  const EN_SUBJECT = /shared a chat with you/;

  afterAll(async () => {
    await db.update(user).set({ locale: null }).where(eq(user.id, bob.id));
    await db.update(user).set({ locale: null }).where(eq(user.id, owner.id));
  });

  it("is the invited account's language when it has one", async () => {
    await db.update(user).set({ locale: "bn" }).where(eq(user.id, bob.id));
    await db.update(user).set({ locale: "en" }).where(eq(user.id, owner.id));
    const { chatId } = await seedChat(owner.id, ["Hi", "Hello"]);
    const before = Date.now();
    await inviteToShare(owner, chatId, [bob.email.toUpperCase()], "en");
    const mail = await waitForEmail(bob.email, BN_SUBJECT, {
      after: before - 1000,
    });
    expect(mail.subject).toBe("Ada Owner আপনার সঙ্গে একটি চ্যাট শেয়ার করেছেন");
    expect(mail.text).toContain("“Trip planning” চ্যাটটি");
  });

  it("is the sharer's language for an address without an account", async () => {
    await db.update(user).set({ locale: null }).where(eq(user.id, owner.id));
    const nobody = uniqueEmail("share-nobody");
    const { chatId } = await seedChat(owner.id, ["Hi", "Hello"]);
    const before = Date.now();
    // No saved language for the sharer: their browser's.
    await inviteToShare(owner, chatId, [nobody], "bn");
    await waitForEmail(nobody, BN_SUBJECT, { after: before - 1000 });

    // A saved language for the sharer wins over the browser's.
    await db.update(user).set({ locale: "en" }).where(eq(user.id, owner.id));
    const other = uniqueEmail("share-nobody");
    const { chatId: second } = await seedChat(owner.id, ["Hi", "Hello"]);
    const result = await inviteToShare(owner, second, [other], "bn");
    await waitForEmail(other, EN_SUBJECT, { after: before - 1000 });
    // Nothing in the answer tells the two cases apart.
    expect(Object.keys(result).sort()).toEqual(["failed", "share"]);
  });

  it("ignores the language of an unverified account with the address", async () => {
    const [unverified] = await db
      .insert(user)
      .values({
        name: "Unverified",
        email: uniqueEmail("share-unverified"),
        emailVerified: false,
        locale: "bn",
      })
      .returning();
    if (!unverified) {
      throw new Error("no user");
    }
    await db.update(user).set({ locale: "en" }).where(eq(user.id, owner.id));
    const { chatId } = await seedChat(owner.id, ["Hi", "Hello"]);
    const before = Date.now();
    await inviteToShare(owner, chatId, [unverified.email], "bn");
    await waitForEmail(unverified.email, EN_SUBJECT, { after: before - 1000 });
  });
});

describe("snapshots", () => {
  it("show what was shared until the owner updates them", async () => {
    const { chatId, ids } = await seedChat(owner.id, ["First", "Answer one"]);
    const share = await setSharePublic(owner.id, chatId, true);
    const shareId = share?.shareId ?? "";
    const before = share?.snapshotAt;

    await appendMessages(chatId, ids.at(-1) ?? null, ["Second", "Answer two"]);
    expect(texts(await loadSharedChat(shareId, null))).toEqual([
      "First",
      "Answer one",
    ]);
    expect((await getChatShare(owner.id, chatId))?.share?.outdated).toBe(true);

    const updated = await updateShareSnapshot(owner.id, chatId);
    expect(updated.outdated).toBe(false);
    expect(updated.shareId).toBe(shareId);
    expect(new Date(updated.snapshotAt).getTime()).toBeGreaterThanOrEqual(
      new Date(before ?? 0).getTime(),
    );
    expect(texts(await loadSharedChat(shareId, null))).toEqual([
      "First",
      "Answer one",
      "Second",
      "Answer two",
    ]);
  });

  it("never include usage or the run", async () => {
    const { chatId, ids } = await seedChat(owner.id, ["Q", "A"]);
    await db
      .update(message)
      .set({
        metadata: {
          runId: "wrun_secret",
          requestedModel: "claude-opus-5-6",
          status: "completed",
          usage: { costNanoUsd: 5, creditMicros: 7, totalTokens: 9 },
        },
      })
      .where(eq(message.id, ids[1] ?? ""));
    const share = await setSharePublic(owner.id, chatId, true);
    const shared = await loadSharedChat(share?.shareId ?? "", null);
    expect(shared?.messages[1]?.metadata).toEqual({ status: "completed" });
    expect(JSON.stringify(shared)).not.toContain("wrun_secret");
  });
});

describe("stopping and the end of a chat", () => {
  it("kills the link; sharing again makes a new one", async () => {
    const { chatId } = await seedChat(owner.id, ["Hi", "Hello"]);
    const first = (await setSharePublic(owner.id, chatId, true))?.shareId ?? "";
    expect(await stopSharing(owner.id, chatId)).toBe(true);
    expect(await getChatShare(owner.id, chatId)).toEqual({ share: null });
    expect(await loadSharedChat(first, null)).toBeNull();
    expect(await loadSharedChat(first, asViewer(owner))).toBeNull();

    const second =
      (await setSharePublic(owner.id, chatId, true))?.shareId ?? "";
    expect(second).not.toBe(first);
    expect(await loadSharedChat(first, null)).toBeNull();
    expect((await loadSharedChat(second, null))?.access).toBe("public");
    expect(await stopSharing(owner.id, chatId)).toBe(true);
    // Stopping when not shared is fine.
    expect(await stopSharing(owner.id, chatId)).toBe(true);
  });

  it("goes with the chat", async () => {
    const { chatId } = await seedChat(owner.id, ["Hi", "Hello"]);
    const share = await inviteToShare(owner, chatId, [carol.email]);
    expect(await deleteChat(owner.id, chatId)).toBe(true);
    expect(
      await db
        .select()
        .from(chatShare)
        .where(eq(chatShare.id, share.share.shareId)),
    ).toEqual([]);
    expect(
      await db
        .select()
        .from(chatShareRecipient)
        .where(eq(chatShareRecipient.shareId, share.share.shareId)),
    ).toEqual([]);
  });

  it("ends up with one share when created concurrently", async () => {
    const { chatId } = await seedChat(owner.id, ["Hi", "Hello"]);
    const results = await Promise.all([
      setSharePublic(owner.id, chatId, true),
      setSharePublic(owner.id, chatId, true),
      inviteToShare(owner, chatId, [carol.email]).then((r) => r.share),
      setSharePublic(owner.id, chatId, true),
      inviteToShare(owner, chatId, [carol.email]).then((r) => r.share),
    ]);
    const ids = new Set(results.map((state) => state?.shareId));
    expect(ids.size).toBe(1);
    expect(
      await db.select().from(chatShare).where(eq(chatShare.chatId, chatId)),
    ).toHaveLength(1);
    expect(
      (await getChatShare(owner.id, chatId))?.share?.recipients,
    ).toHaveLength(1);
  });
});

describe("the chat list", () => {
  it("says which chats are shared, and how", async () => {
    const open = await seedChat(owner.id, ["a", "b"], { title: "Open" });
    const closed = await seedChat(owner.id, ["a", "b"], { title: "Closed" });
    const none = await seedChat(owner.id, ["a", "b"], { title: "None" });
    await setSharePublic(owner.id, open.chatId, true);
    await inviteToShare(owner, closed.chatId, [carol.email]);
    const { items } = await listChats(owner.id, { limit: 100 });
    const sharing = (chatId: string) =>
      items.find((item) => item.id === chatId)?.sharing;
    expect(sharing(open.chatId)).toBe("public");
    expect(sharing(closed.chatId)).toBe("restricted");
    expect(sharing(none.chatId)).toBeNull();
  });
});

describe("limits", () => {
  it("counts a weighted rate limit by its cost", async () => {
    const key = `itest-weighted-${id()}`;
    const rule = { window: 60, max: 10 };
    expect((await consumeRateLimit(key, rule, 7)).allowed).toBe(true);
    expect((await consumeRateLimit(key, rule, 3)).allowed).toBe(true);
    expect((await consumeRateLimit(key, rule)).allowed).toBe(false);
    await expect(consumeRateLimit(key, rule, 0)).rejects.toThrow(RangeError);
    await expect(consumeRateLimit(key, rule, 1.5)).rejects.toThrow(RangeError);
  });

  it("caps the recipients of a chat, changing nothing when over", async () => {
    const { chatId } = await seedChat(owner.id, ["Hi", "Hello"]);
    const share = await setSharePublic(owner.id, chatId, false);
    expect(share).toBeNull();
    const { share: created } = await inviteToShare(owner, chatId, [
      carol.email,
    ]);
    await db.insert(chatShareRecipient).values(
      Array.from({ length: MAX_SHARE_RECIPIENTS - 2 }, (_, index) => ({
        shareId: created.shareId,
        email: `filler-${index}@cap.itest.example.com`,
      })),
    );
    expect(
      await refusal(
        inviteToShare(owner, chatId, [
          "one@cap.itest.example.com",
          "two@cap.itest.example.com",
        ]),
      ),
    ).toBe("too-many-recipients");
    expect(
      (await getChatShare(owner.id, chatId))?.share?.recipients,
    ).toHaveLength(MAX_SHARE_RECIPIENTS - 1);
    // Exactly at the cap is fine; addresses already there do not count.
    const last = await inviteToShare(owner, chatId, [
      carol.email,
      "one@cap.itest.example.com",
    ]);
    expect(last.share.recipients).toHaveLength(MAX_SHARE_RECIPIENTS);
  });

  it("limits invitation emails per day, counted per address before sending", async () => {
    const { chatId } = await seedChat(owner.id, ["Hi", "Hello"]);
    await consumeRateLimit(
      `share-invites:${owner.id}`,
      { window: 24 * 60 * 60, max: SHARE_INVITES_PER_DAY },
      SHARE_INVITES_PER_DAY - 1,
    );
    const two = ["x1@daily.itest.example.com", "x2@daily.itest.example.com"];
    expect(await refusal(inviteToShare(owner, chatId, two))).toBe(
      "rate-limited",
    );
    // Refused as a whole: no share, no recipient.
    expect(await getChatShare(owner.id, chatId)).toEqual({ share: null });
    // The refused request was not counted: one more still fits.
    const one = await inviteToShare(owner, chatId, [
      "x1@daily.itest.example.com",
    ]);
    expect(one.share.recipients).toHaveLength(1);
    expect(
      await refusal(
        inviteToShare(owner, chatId, ["x2@daily.itest.example.com"]),
      ),
    ).toBe("rate-limited");
  });
});

describe("a banned owner's shares", () => {
  it("look like missing ones everywhere", async () => {
    const { chatId } = await seedChat(owner.id, ["Hi", "Hello"]);
    const { share } = await inviteToShare(owner, chatId, [bob.email]);
    await setSharePublic(owner.id, chatId, true);
    await db
      .insert(userBan)
      .values({ userId: owner.id, reason: "test", expiresAt: null });
    try {
      expect(await loadSharedChat(share.shareId, asViewer(bob))).toBeNull();
      expect(await loadSharedChat(share.shareId, null)).toBeNull();
      expect(
        (await listSharedWithMe(asViewer(bob))).some(
          (item) => item.shareId === share.shareId,
        ),
      ).toBe(false);
      expect(await resolveShareAccess(share.shareId, null)).toBeNull();
    } finally {
      await db.delete(userBan).where(eq(userBan.userId, owner.id));
    }
    // An expired ban is no ban.
    await db.insert(userBan).values({
      userId: owner.id,
      reason: "test",
      expiresAt: new Date(Date.now() - 1000),
    });
    try {
      expect((await loadSharedChat(share.shareId, null))?.access).toBe(
        "public",
      );
    } finally {
      await db.delete(userBan).where(eq(userBan.userId, owner.id));
    }
  });
});

// --- The image route -------------------------------------------------------------

async function webp(color: string): Promise<Uint8Array> {
  return new Uint8Array(
    await sharp({
      create: { width: 64, height: 48, channels: 3, background: color },
    })
      .webp()
      .toBuffer(),
  );
}

/** A ready attachment of the owner, with its objects, linked to a message. */
async function seedAttachment(
  chatId: string,
  messageId: string,
  kind: "image" | "pdf",
): Promise<string> {
  const data =
    kind === "image"
      ? await webp("#3366ff")
      : new TextEncoder().encode("%PDF-1.4\n%%EOF\n");
  const storageKey = newAttachmentKey(owner.id);
  await putObject({
    key: storageKey,
    body: data,
    contentType: kind === "image" ? "image/webp" : "application/pdf",
    contentLength: data.byteLength,
  });
  let thumbnailKey: string | null = null;
  if (kind === "image") {
    const thumbnail = await webp("#ff3366");
    const key = newAttachmentKey(owner.id);
    await putObject({
      key,
      body: thumbnail,
      contentType: "image/webp",
      contentLength: thumbnail.byteLength,
    });
    thumbnailKey = key;
  }
  const [row] = await db
    .insert(attachment)
    .values({
      userId: owner.id,
      storageKey,
      thumbnailKey,
      filename: kind === "image" ? "chart.png" : "report.pdf",
      mediaType: kind === "image" ? "image/webp" : "application/pdf",
      byteSize: data.byteLength,
      contentHash: createHash("sha256").update(data).digest("hex"),
      status: "ready",
      chatId,
      messageId,
    })
    .returning({ id: attachment.id });
  if (!row) {
    throw new Error("no attachment");
  }
  return row.id;
}

const filePart = (attachmentId: string, mediaType: string) => ({
  type: "file",
  mediaType,
  filename: mediaType === "image/png" ? "chart.png" : "report.pdf",
  url: attachmentUrl(attachmentId),
});

/** Put file parts on a stored message (as the chat saves them). */
async function addFileParts(messageId: string, parts: unknown[]) {
  await db
    .update(message)
    .set({
      parts: sql`${JSON.stringify(parts)}::jsonb || ${message.parts}`,
    })
    .where(eq(message.id, messageId));
}

async function getImage(
  as: Viewer | null,
  shareId: string,
  attachmentId: string,
  {
    query = "",
    headers = {},
  }: { query?: string; headers?: Record<string, string> } = {},
): Promise<Response> {
  const requestHeaders = as
    ? as.browser.headers(headers)
    : new Headers(headers);
  setRequestHeaders(requestHeaders);
  const { GET } = await shareRoute();
  return GET(
    new Request(
      `${BASE}/api/share/${shareId}/attachments/${attachmentId}${query}`,
      { headers: requestHeaders },
    ),
    { params: Promise.resolve({ shareId, attachmentId }) },
  );
}

describe("GET /api/share/<shareId>/attachments/<id>", () => {
  let chatId: string;
  let shareId: string;
  let image: string;
  let document: string;
  let later: string;
  let elsewhere: string;
  let notFoundBody: string;

  beforeAll(async () => {
    const seeded = await seedChat(owner.id, ["Look at this", "Nice chart"]);
    chatId = seeded.chatId;
    const first = seeded.ids[0] ?? "";
    image = await seedAttachment(chatId, first, "image");
    document = await seedAttachment(chatId, first, "pdf");
    await addFileParts(first, [
      filePart(image, "image/png"),
      filePart(document, "application/pdf"),
    ]);
    const { share } = await inviteToShare(owner, chatId, [bob.email]);
    shareId = share.shareId;

    // A later message (after the snapshot) with its own image.
    const [laterMessage] = await appendMessages(
      chatId,
      seeded.ids.at(-1) ?? null,
      ["One more", "Sure"],
    );
    later = await seedAttachment(chatId, laterMessage ?? "", "image");
    await addFileParts(laterMessage ?? "", [filePart(later, "image/png")]);

    // Another chat's image.
    const other = await seedChat(owner.id, ["Other", "Chat"]);
    elsewhere = await seedAttachment(other.chatId, other.ids[0] ?? "", "image");
    await addFileParts(other.ids[0] ?? "", [filePart(elsewhere, "image/png")]);

    notFoundBody = await (await getImage(null, id(), id())).text();
  });

  const expectNotFound = async (response: Response) => {
    expect(response.status).toBe(404);
    expect(await response.text()).toBe(notFoundBody);
    expect(response.headers.get("cache-control")).toBe("no-store");
  };

  it("serves an image on the path to an invited viewer, revalidated every time", async () => {
    const response = await getImage(bob, shareId, image);
    expect(response.status).toBe(200);
    expect(response.headers.get("content-type")).toBe("image/webp");
    expect(response.headers.get("cache-control")).toBe("private, no-cache");
    expect(response.headers.get("x-content-type-options")).toBe("nosniff");
    expect(response.headers.get("content-security-policy")).toBe(
      "default-src 'none'; sandbox",
    );
    expect(response.headers.get("cross-origin-resource-policy")).toBe(
      "same-origin",
    );
    expect(response.headers.get("vary")).toBe("Cookie");
    expect(response.headers.get("content-disposition")).toBe("inline");
    const etag = response.headers.get("etag") ?? "";
    expect(etag).toMatch(/^"[0-9a-f]{64}"$/);
    expect((await response.arrayBuffer()).byteLength).toBeGreaterThan(0);

    const thumbnail = await getImage(bob, shareId, image, {
      query: "?variant=thumbnail",
    });
    expect(thumbnail.status).toBe(200);
    expect(thumbnail.headers.get("etag")).toBe(
      etag.replace(/"$/, '-thumbnail"'),
    );

    const revalidated = await getImage(bob, shareId, image, {
      headers: { "if-none-match": etag },
    });
    expect(revalidated.status).toBe(304);
    // No 304 without access: the ETag does not reveal the image exists.
    await expectNotFound(
      await getImage(carol, shareId, image, {
        headers: { "if-none-match": etag },
      }),
    );
  });

  it("is a 404 for everyone the share is not open to", async () => {
    await expectNotFound(await getImage(carol, shareId, image));
    await expectNotFound(await getImage(null, shareId, image));
    await expectNotFound(
      await getImage(bob, shareId, image, { query: "?variant=original" }),
    );
    await expectNotFound(await getImage(bob, "not-a-uuid", image));
    await expectNotFound(await getImage(bob, shareId, "not-a-uuid"));
  });

  it("never serves documents, later images or other chats' images", async () => {
    await expectNotFound(await getImage(bob, shareId, document));
    await expectNotFound(await getImage(bob, shareId, later));
    await expectNotFound(await getImage(bob, shareId, elsewhere));
  });

  it("serves an anonymous viewer of a public share", async () => {
    await setSharePublic(owner.id, chatId, true);
    expect((await getImage(null, shareId, image)).status).toBe(200);
    expect((await getImage(carol, shareId, image)).status).toBe(200);
    await expectNotFound(await getImage(null, shareId, document));
    await expectNotFound(await getImage(null, shareId, later));
  });

  it("serves a later image once the snapshot includes it", async () => {
    await updateShareSnapshot(owner.id, chatId);
    expect((await getImage(bob, shareId, later)).status).toBe(200);
  });

  it("is a 404 while the owner is banned", async () => {
    await db
      .insert(userBan)
      .values({ userId: owner.id, reason: "test", expiresAt: null });
    try {
      await expectNotFound(await getImage(bob, shareId, image));
      await expectNotFound(await getImage(null, shareId, image));
    } finally {
      await db.delete(userBan).where(eq(userBan.userId, owner.id));
    }
  });

  it("is a 404 once sharing stopped", async () => {
    expect(await stopSharing(owner.id, chatId)).toBe(true);
    await expectNotFound(await getImage(bob, shareId, image));
    await expectNotFound(await getImage(null, shareId, image));
  });
});

describe("server actions", () => {
  const actions = () => import("@/lib/sharing/actions");

  /** Bob's own chat, acted on through his session. */
  async function asBob() {
    setRequestHeaders(bob.browser.headers());
    return seedChat(bob.id, ["Bob asks", "Bob hears"], { title: "Bob's" });
  }

  it("share, open, update and stop, answering with the share", async () => {
    const { chatId } = await asBob();
    const {
      shareChatWithPeopleAction,
      setSharePublicAction,
      updateShareSnapshotAction,
      removeShareRecipientAction,
      stopSharingAction,
    } = await actions();

    const invited = await shareChatWithPeopleAction({
      chatId,
      emails: [carol.email.toUpperCase()],
    });
    expect(invited).toMatchObject({
      ok: true,
      data: {
        failed: [],
        share: { recipients: [{ email: carol.email.toLowerCase() }] },
      },
    });
    expect(
      await setSharePublicAction({ chatId, isPublic: true }),
    ).toMatchObject({ ok: true, data: { isPublic: true } });
    expect(await updateShareSnapshotAction({ chatId })).toMatchObject({
      ok: true,
      data: { outdated: false },
    });
    expect(
      await removeShareRecipientAction({ chatId, email: carol.email }),
    ).toMatchObject({ ok: true, data: { recipients: [] } });
    expect(await stopSharingAction({ chatId })).toEqual({
      ok: true,
      data: null,
    });
    expect(await getChatShare(bob.id, chatId)).toEqual({ share: null });
  });

  it("validate the input and say why, in a sentence", async () => {
    const { chatId } = await asBob();
    const { shareChatWithPeopleAction, setSharePublicAction } = await actions();
    expect(
      await shareChatWithPeopleAction({ chatId, emails: ["not-an-email"] }),
    ).toEqual({
      ok: false,
      status: 400,
      error: "Enter a valid email address.",
    });
    expect(await shareChatWithPeopleAction({ chatId, emails: [] })).toEqual({
      ok: false,
      status: 400,
      error: "Add at least one email address.",
    });
    expect(
      await shareChatWithPeopleAction({
        chatId,
        emails: Array.from(
          { length: MAX_INVITES_PER_REQUEST + 1 },
          (_, index) => `many-${index}@actions.itest.example.com`,
        ),
      }),
    ).toEqual({
      ok: false,
      status: 400,
      error: `You can invite up to ${MAX_INVITES_PER_REQUEST} people at a time.`,
    });
    expect(
      await setSharePublicAction({ chatId: "nope", isPublic: true }),
    ).toMatchObject({ ok: false, status: 400 });
  });

  it("refuse someone else's chat like a missing one, and say what blocks a share", async () => {
    const { chatId } = await asBob();
    const {
      setSharePublicAction,
      updateShareSnapshotAction,
      shareChatWithPeopleAction,
      stopSharingAction,
    } = await actions();
    const others = await seedChat(owner.id, ["Not", "Bob's"]);
    const notFound = { ok: false, status: 400, error: "Chat not found." };
    expect(
      await setSharePublicAction({ chatId: others.chatId, isPublic: true }),
    ).toEqual(notFound);
    expect(
      await setSharePublicAction({ chatId: id(), isPublic: true }),
    ).toEqual(notFound);
    expect(await stopSharingAction({ chatId: others.chatId })).toEqual(
      notFound,
    );

    expect(await updateShareSnapshotAction({ chatId })).toEqual({
      ok: false,
      status: 400,
      error: "This chat isn't shared.",
    });
    await db
      .update(chat)
      .set({ activeRunId: "wrun_test_running" })
      .where(eq(chat.id, chatId));
    expect(await setSharePublicAction({ chatId, isPublic: true })).toEqual({
      ok: false,
      status: 400,
      error: "Wait for the answer to finish, then share.",
    });
    await db.update(chat).set({ activeRunId: null }).where(eq(chat.id, chatId));

    await consumeRateLimit(
      `share-invites:${bob.id}`,
      { window: 24 * 60 * 60, max: SHARE_INVITES_PER_DAY },
      SHARE_INVITES_PER_DAY,
    );
    expect(
      await shareChatWithPeopleAction({
        chatId,
        emails: ["late@actions.itest.example.com"],
      }),
    ).toEqual({
      ok: false,
      status: 429,
      error: "You've sent too many invitations today. Try again tomorrow.",
    });
  });

  it("refuse a post from another origin", async () => {
    const { chatId } = await asBob();
    setRequestHeaders(bob.browser.headers({ origin: "https://evil.example" }));
    const { stopSharingAction } = await actions();
    expect(await stopSharingAction({ chatId })).toMatchObject({
      ok: false,
      status: 403,
    });
  });
});
