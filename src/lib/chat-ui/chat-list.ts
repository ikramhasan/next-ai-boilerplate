import type { Effort, ModelId } from "@/lib/ai/models";

/*
 * The conversation list on the client, read from the local replica (the
 * sync engine's snapshot: every chat, archived included, sorted, with this
 * tab's queued edits applied). Pure and framework free; React reads a
 * `ChatListView` through `useSyncExternalStore`.
 *
 * - The sidebar shows unarchived chats, the archived dialog archived ones,
 *   30 at a time; "load more" reveals the next 30 from memory.
 * - `ready` once local data is in memory and it has rows (or the first
 *   pull reached the server: an empty list is then really empty).
 * - `hasMore` while rows remain locally, or until the first pull, which
 *   may bring more.
 */

/** A chat as the list shows it (`SyncChat` without its versions). */
export interface ChatListItem {
  id: string;
  title: string | null;
  modelId: ModelId;
  effort: Effort;
  pinned: boolean;
  archived: boolean;
  createdAt: string;
  lastMessageAt: string;
  running: boolean;
  unread: boolean;
  /** Shared with anyone who has the link, with invited people, or not. */
  sharing: "public" | "restricted" | null;
}

export const LIST_PAGE_SIZE = 30;

export interface ChatListSnapshot {
  items: readonly ChatListItem[];
  hasMore: boolean;
  /** More may arrive from the first pull (nothing more to reveal here). */
  loadingMore: boolean;
  ready: boolean;
}

/** The part of the engine's snapshot the list reads. */
export interface ListSource {
  loaded: boolean;
  synced: boolean;
  chats: readonly ChatListItem[];
}

export const EMPTY_LIST: ChatListSnapshot = {
  items: [],
  hasMore: false,
  loadingMore: false,
  ready: false,
};

export function compareChats(a: ChatListItem, b: ChatListItem): number {
  if (a.pinned !== b.pinned) {
    return a.pinned ? -1 : 1;
  }
  if (a.lastMessageAt !== b.lastMessageAt) {
    return a.lastMessageAt < b.lastMessageAt ? 1 : -1;
  }
  if (a.id === b.id) {
    return 0;
  }
  return a.id < b.id ? 1 : -1;
}

export function deriveChatList(
  source: ListSource,
  archived: boolean,
  shown: number,
): ChatListSnapshot {
  const matching = source.chats.filter((chat) => chat.archived === archived);
  const remaining = matching.length > shown;
  return {
    items: remaining ? matching.slice(0, shown) : matching,
    hasMore: remaining || !source.synced,
    loadingMore: !(remaining || source.synced),
    ready: source.loaded && (matching.length > 0 || source.synced),
  };
}

function sameItems(
  a: readonly ChatListItem[],
  b: readonly ChatListItem[],
): boolean {
  return a.length === b.length && a.every((item, index) => b[index] === item);
}

/** One list (sidebar or archived) over a source that notifies. */
export class ChatListView {
  private shown = LIST_PAGE_SIZE;
  private last: { source: ListSource; shown: number } | null = null;
  private snapshot: ChatListSnapshot = EMPTY_LIST;
  private readonly listeners = new Set<() => void>();

  constructor(
    private readonly source: {
      subscribe(listener: () => void): () => void;
      getSnapshot(): ListSource;
    },
    private readonly archived: boolean,
  ) {}

  subscribe = (listener: () => void) => {
    this.listeners.add(listener);
    const unsubscribe = this.source.subscribe(listener);
    return () => {
      this.listeners.delete(listener);
      unsubscribe();
    };
  };

  getSnapshot = (): ChatListSnapshot => {
    const source = this.source.getSnapshot();
    if (this.last?.source === source && this.last.shown === this.shown) {
      return this.snapshot;
    }
    this.last = { source, shown: this.shown };
    const next = deriveChatList(source, this.archived, this.shown);
    const current = this.snapshot;
    // Unchanged in substance: keep the object (no re-render).
    if (
      next.ready !== current.ready ||
      next.hasMore !== current.hasMore ||
      next.loadingMore !== current.loadingMore ||
      !sameItems(next.items, current.items)
    ) {
      this.snapshot = next;
    }
    return this.snapshot;
  };

  /** Reveals the next page from memory. */
  showMore() {
    if (!this.getSnapshot().hasMore) {
      return;
    }
    this.shown += LIST_PAGE_SIZE;
    for (const listener of this.listeners) {
      listener();
    }
  }
}

/** The chat a pathname shows: `/chat/<uuid>`, else null (a new chat). */
export function chatIdFromPath(pathname: string | null): string | null {
  return (
    /^\/chat\/([0-9a-f-]{36})\/?$/i.exec(pathname ?? "")?.[1]?.toLowerCase() ??
    null
  );
}

/** A list item from the JSON the search route returns (dates as strings). */
export function toListItem(raw: {
  id: string;
  title: string | null;
  modelId: string;
  effort: string;
  pinned: boolean;
  archived: boolean;
  createdAt: string | Date;
  lastMessageAt: string | Date;
  running: boolean;
  unread: boolean;
  /** Absent from JSON written before sharing existed: not shared. */
  sharing?: "public" | "restricted" | null;
}): ChatListItem {
  return {
    id: raw.id,
    title: raw.title,
    modelId: raw.modelId as ModelId,
    effort: raw.effort as Effort,
    pinned: raw.pinned,
    archived: raw.archived,
    createdAt: new Date(raw.createdAt).toISOString(),
    lastMessageAt: new Date(raw.lastMessageAt).toISOString(),
    running: raw.running,
    unread: raw.unread,
    sharing: raw.sharing ?? null,
  };
}
