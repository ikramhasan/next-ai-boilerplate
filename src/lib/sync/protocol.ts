import { z } from "zod";
import type { ChatUIMessage } from "@/lib/ai/chat/types";
import type { Effort, ModelId } from "@/lib/ai/models";
import type { BranchedFrom, BranchInfo } from "@/lib/chat-ui/chat-snapshot";
import type { ChatFeedback } from "@/lib/feedback/types";
import { storableText } from "@/lib/storable-text";

/*
 * The sync protocol between the server and a browser's local replica, as
 * both sides share it. Client-safe: types and zod only. Rules for changing
 * it are in AGENTS.md ("Local replica").
 *
 * Postgres is the truth. Every change to a user's synced rows gets that
 * user's next version (`sync_state`, stamped by deferred triggers at
 * commit, so versions are in commit order). A browser keeps the last
 * version it has seen (its cursor) and asks for everything after it:
 *
 *   GET  /api/sync?since=<cursor>       pull: what changed since
 *   GET  /api/sync/events               a hint that something changed
 *   POST /api/sync/mutations            the browser's queued edits
 *   GET  /api/chats/<id>                one chat's content, on demand
 *
 * The hint decides nothing: the pull is the only thing a replica believes.
 */

/** Bumped on a change an older client cannot read: such a client reloads. */
export const SYNC_PROTOCOL = 1;

/** Rows a pull returns at most; the client asks again while `more`. */
export const SYNC_PAGE_SIZE = 500;

/** Mutations one push carries at most. */
export const MAX_MUTATIONS_PER_PUSH = 20;

/**
 * A chat as the list shows it, with its versions. `version` moves on any
 * change to the chat; `contentVersion` only when what the chat's page
 * shows changed (its messages, the selected branch, the active run, the
 * owner's ratings), so a rename elsewhere does not make a cached
 * conversation stale.
 */
export interface SyncChat {
  id: string;
  title: string | null;
  modelId: ModelId;
  effort: Effort;
  pinned: boolean;
  archived: boolean;
  /** ISO 8601. */
  createdAt: string;
  /** ISO 8601. */
  lastMessageAt: string;
  running: boolean;
  unread: boolean;
  sharing: "public" | "restricted" | null;
  version: number;
  contentVersion: number;
}

export interface PullResponse {
  /** The signed-in user: a replica that belongs to someone else is wiped. */
  userId: string;
  /**
   * Changes when everything local must be dropped and fetched again (a
   * protocol change, an operator's reset, the viewer's admin status).
   */
  epoch: string;
  /** False: keep nothing on the device (the operator's switch). */
  persist: boolean;
  /** Drop every local row first: `chats` then starts from nothing. */
  reset: boolean;
  /** Send as `since` next time. */
  cursor: number;
  /** Chats that changed after `since`, as they are now. */
  chats: SyncChat[];
  /** Ids of chats deleted after `since`. */
  deleted: string[];
  /** More changes wait: pull again from `cursor`. */
  more: boolean;
}

/** One chat's content: what `/api/chats/<id>` returns and a replica keeps. */
export interface ChatBody {
  chat: SyncChat;
  /** The selected branch. */
  messages: ChatUIMessage[];
  activeRunId: string | null;
  branches: Record<string, BranchInfo>;
  feedback: ChatFeedback;
  /** Null: not a branch, or the chat it came from is gone. */
  branchedFrom: BranchedFrom | null;
}

const chatId = z.uuid();
const mutationId = z.uuid();

/** Longer titles are refused; the server trims to its own limit. */
const MAX_MUTATION_TITLE_CHARS = 240;

/**
 * The edits a browser may queue while offline. Each sets a value, so
 * sending one twice changes nothing more; the last one to arrive wins.
 * Names are part of the protocol: a queued edit outlives a deploy, so
 * never rename one (add a new name, keep reading the old).
 */
export const syncMutationSchema = z.discriminatedUnion("name", [
  z.object({
    id: mutationId,
    name: z.literal("chat.rename"),
    args: z.object({
      chatId,
      title: z.string().max(MAX_MUTATION_TITLE_CHARS).transform(storableText),
    }),
  }),
  z.object({
    id: mutationId,
    name: z.literal("chat.pin"),
    args: z.object({ chatId, pinned: z.boolean() }),
  }),
  z.object({
    id: mutationId,
    name: z.literal("chat.archive"),
    args: z.object({ chatId, archived: z.boolean() }),
  }),
  z.object({
    id: mutationId,
    name: z.literal("chat.delete"),
    args: z.object({ chatId }),
  }),
  z.object({
    id: mutationId,
    name: z.literal("chat.read"),
    args: z.object({ chatId }),
  }),
  z.object({
    id: mutationId,
    name: z.literal("chat.branch"),
    args: z.object({ chatId, messageId: z.uuid() }),
  }),
]);

export type SyncMutation = z.infer<typeof syncMutationSchema>;

export const pushRequestSchema = z.object({
  /** The replica's cursor: the answer carries a pull from here. */
  since: z.number().int().min(0),
  mutations: z.array(z.unknown()).min(1).max(MAX_MUTATIONS_PER_PUSH),
});

/**
 * Why a mutation was not applied. `not-found` and `invalid` are final (the
 * browser drops the edit and shows the server's state again);
 * `rate-limited` is not (it stays queued, as do the ones after it).
 */
export type MutationRefusal = "not-found" | "invalid" | "rate-limited";

export type MutationResult =
  { id: string; ok: true } | { id: string; ok: false; code: MutationRefusal };

export interface PushResponse {
  /** One per mutation sent, in order; stops at the first `rate-limited`. */
  results: MutationResult[];
  /** A pull from the request's `since`, taken after the mutations ran. */
  sync: PullResponse;
}

/** The event `/api/sync/events` sends when the user's data changed. */
export const SYNC_POKE_EVENT = "poke";
