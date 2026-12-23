import { eq, sql } from "drizzle-orm";
import { afterAll, describe, expect, it, vi } from "vitest";
import { closeDb, db } from "@/db/client";
import { attachment } from "@/db/schema/attachment";
import { user } from "@/db/schema/auth";
import { chat, message, run, toolCall } from "@/db/schema/chat";
import { chatShare } from "@/db/schema/share";
import { branchChat } from "@/lib/ai/chat/branch-chat";
import type { ToolContext } from "@/lib/ai/tools/run-tool";
import { saveSandboxFile } from "@/lib/ai/tools/save-file-store";
import { cleanupUnattachedAttachments } from "@/lib/attachments/cleanup";
import { deleteChatAttachments } from "@/lib/attachments/model";
import {
  deleteAllUserAttachments,
  findServableAttachment,
} from "@/lib/attachments/store";
import { attachmentIdFromUrl } from "@/lib/attachments/url";
import { resolveShareAccess } from "@/lib/sharing/access";
import { findSharedImage } from "@/lib/sharing/viewer";
import { deleteUsersAndCalls, uniqueEmail } from "./auth-harness";

vi.mock("next/headers", () => import("./next-headers-mock"));

/*
 * `saveFile` against the real database and storage, with the mock provider's
 * files (forced by vitest.integration.config.mts).
 */

const CHART = "https://backend.composio.dev/api/v3/sl/mock-chart";
const TABLE = "https://backend.composio.dev/api/v3/sl/mock-table";
const GONE = "https://backend.composio.dev/api/v3/sl/expired";
const userIds: string[] = [];

function one<T>(rows: T[]): T {
  const [row] = rows;
  if (!row) {
    throw new Error("no row");
  }
  return row;
}

/** A chat whose running answer has run sandbox code that printed `links`. */
async function sandboxChat(label: string, links: string[]) {
  const owner = one(
    await db
      .insert(user)
      .values({ name: label, email: uniqueEmail(label), emailVerified: true })
      .returning({ id: user.id }),
  );
  userIds.push(owner.id);
  const { id: chatId } = one(
    await db
      .insert(chat)
      .values({
        userId: owner.id,
        modelId: "claude-opus-5-6",
        effort: "medium",
      })
      .returning({ id: chat.id }),
  );
  const { id: messageId } = one(
    await db
      .insert(message)
      .values({
        id: crypto.randomUUID(),
        chatId,
        role: "assistant",
        parts: [],
        status: "streaming",
      })
      .returning({ id: message.id }),
  );
  const runId = `wrun_test_${crypto.randomUUID()}`;
  await db.insert(run).values({
    id: runId,
    chatId,
    userId: owner.id,
    assistantMessageId: messageId,
    trigger: "submit",
    requestedModelId: "claude-opus-5-6",
    effort: "medium",
  });
  await db.insert(toolCall).values({
    runId,
    messageId,
    userId: owner.id,
    toolCallId: `toolu_${crypto.randomUUID()}`,
    toolName: "COMPOSIO_REMOTE_WORKBENCH",
    output: { stdout: links.join("\n") },
    status: "succeeded",
  });
  const context = (): ToolContext => ({
    userId: owner.id,
    chatId,
    runId,
    messageId,
    toolCallId: `toolu_${crypto.randomUUID()}`,
    toolName: "saveFile",
    attempt: 1,
    timeZone: null,
  });
  return { userId: owner.id, chatId, messageId, context };
}

const filesOf = (chatId: string) =>
  db.select().from(attachment).where(eq(attachment.chatId, chatId));

afterAll(async () => {
  for (const id of userIds) {
    await deleteAllUserAttachments(id).catch(() => undefined);
  }
  await deleteUsersAndCalls(userIds);
  await closeDb();
});

describe("saveFile", () => {
  it("stores an image as the answer's own, once per call", async () => {
    const owner = await sandboxChat("save-image", [CHART]);
    const context = owner.context();
    const input = { url: CHART, name: "Monthly [sales].png" };
    const saved = await saveSandboxFile(input, context);
    expect(saved.kind).toBe("image");
    expect(saved.markdown).toBe(`![Monthly sales](${saved.url})`);
    expect(await saveSandboxFile(input, context)).toEqual(saved);

    const rows = await filesOf(owner.chatId);
    expect(rows).toHaveLength(1);
    expect(rows[0]).toMatchObject({
      userId: owner.userId,
      messageId: owner.messageId,
      mediaType: "image/webp",
      status: "ready",
    });

    // Its owner may load it, nobody else; the hourly cleanup leaves it.
    const id = attachmentIdFromUrl(saved.url) ?? "";
    await cleanupUnattachedAttachments({ olderThanMs: 24 * 60 * 60 * 1000 });
    expect(
      await findServableAttachment({ id, userId: owner.userId }),
    ).not.toBeNull();
    expect(
      await findServableAttachment({ id, userId: crypto.randomUUID() }),
    ).toBeNull();

    // It goes with its chat.
    expect(await deleteChatAttachments(owner)).toBe(1);
  });

  it("gives another file as a download link under its real type", async () => {
    const owner = await sandboxChat("save-table", [TABLE]);
    const saved = await saveSandboxFile(
      { url: TABLE, name: "Sales.csv" },
      owner.context(),
    );
    expect(saved).toMatchObject({
      kind: "file",
      name: "Sales.csv",
      markdown: `[Sales.csv](${saved.url})`,
    });
  });

  it("fetches only a link this chat's sandbox printed", async () => {
    const owner = await sandboxChat("save-own", [CHART, GONE]);
    const other = await sandboxChat("save-other", []);
    const refusal = "Only a file the sandbox uploaded in this chat";
    for (const [url, context] of [
      [CHART, other.context()],
      [TABLE, owner.context()],
      ["http://169.254.169.254/latest", owner.context()],
      [`${CHART}?x=1`, owner.context()],
      [CHART, { ...owner.context(), userId: other.userId }],
    ] as const) {
      await expect(
        saveSandboxFile({ url, name: "x.png" }, context),
        url,
      ).rejects.toThrow(refusal);
    }
    await expect(
      saveSandboxFile({ url: GONE, name: "x.png" }, owner.context()),
    ).rejects.toThrow("link has expired");
    expect(await filesOf(owner.chatId)).toHaveLength(0);
  });

  it("accepts a link printed before the chat was branched off, no other", async () => {
    const owner = await sandboxChat("save-branch", []);
    const printed = (url: string) => ({
      type: "tool-COMPOSIO_REMOTE_WORKBENCH",
      toolCallId: `toolu_${crypto.randomUUID()}`,
      state: "output-available",
      input: {},
      output: { stdout: url },
    });
    const finished = { status: "completed" };
    await db
      .update(message)
      .set({ parts: [printed(TABLE)], status: "completed", metadata: finished })
      .where(eq(message.id, owner.messageId));
    // The original goes on and prints another link.
    await db.insert(message).values({
      id: crypto.randomUUID(),
      chatId: owner.chatId,
      parentId: owner.messageId,
      role: "assistant",
      parts: [printed(CHART)],
      status: "completed",
      metadata: finished,
    });
    const branch = await branchChat(
      owner.userId,
      owner.chatId,
      owner.messageId,
      "en",
    );
    if (!branch.ok) {
      throw new Error(branch.reason);
    }
    const context = { ...owner.context(), chatId: branch.chatId };
    expect(
      await saveSandboxFile({ url: TABLE, name: "Sales.csv" }, context),
    ).toMatchObject({ kind: "file" });
    await expect(
      saveSandboxFile(
        { url: CHART, name: "x.png" },
        { ...owner.context(), chatId: branch.chatId },
      ),
    ).rejects.toThrow("Only a file the sandbox uploaded in this chat");
  });

  it("saves at most ten files a run, however many are asked for at once", async () => {
    const owner = await sandboxChat("save-many", [TABLE]);
    const contexts = Array.from({ length: 12 }, owner.context);
    await db.insert(toolCall).values(
      contexts.map((context) => ({
        runId: context.runId,
        messageId: context.messageId,
        userId: context.userId,
        toolCallId: context.toolCallId,
        toolName: "saveFile",
        status: "running" as const,
      })),
    );
    const results = await Promise.allSettled(
      contexts.map((context) =>
        saveSandboxFile({ url: TABLE, name: "a.csv" }, context),
      ),
    );
    expect(results.filter((r) => r.status === "fulfilled")).toHaveLength(10);
    expect(await filesOf(owner.chatId)).toHaveLength(10);
  });

  it("is shown to a share's viewers only from the snapshot that made it", async () => {
    const owner = await sandboxChat("save-share", [CHART, TABLE]);
    const image = await saveSandboxFile(
      { url: CHART, name: "a.png" },
      owner.context(),
    );
    const table = await saveSandboxFile(
      { url: TABLE, name: "a.csv" },
      owner.context(),
    );
    const part = (output: unknown) => ({
      type: "tool-saveFile",
      toolCallId: crypto.randomUUID(),
      state: "output-available",
      input: { url: CHART, name: "a" },
      output,
    });
    const share = one(
      await db
        .insert(chatShare)
        .values({
          chatId: owner.chatId,
          userId: owner.userId,
          leafMessageId: owner.messageId,
          isPublic: true,
        })
        .returning({ id: chatShare.id }),
    );
    const resolved = await resolveShareAccess(share.id, null);
    if (!resolved) {
      throw new Error("no access");
    }
    const id = (url: string) => attachmentIdFromUrl(url) ?? "";
    // Not on the path yet.
    expect(await findSharedImage(resolved.share, id(image.url))).toBeNull();
    await db
      .update(message)
      .set({
        parts: sql`${JSON.stringify([part(image), part(table)])}::jsonb`,
      })
      .where(eq(message.id, owner.messageId));
    expect(await findSharedImage(resolved.share, id(image.url))).not.toBeNull();
    expect(await findSharedImage(resolved.share, id(table.url))).toBeNull();
  });
});
