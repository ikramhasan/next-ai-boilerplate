import type { Effort, ModelId } from "@/lib/ai/models";

/*
 * The conversation list on the client: the server's pages merged with the
 * changes this tab made and has not seen confirmed yet. Pure and framework
 * free (React reads it through `useSyncExternalStore`), so the merge rules
 * are unit-tested.
 *
 * - The server's order is kept: pinned first, then newest first.
 * - A refetch of the first page replaces everything down to the oldest item
 *   it returned; older items loaded by "load more" stay.
 * - An optimistic change (rename, pin, archive, delete, a new chat, a run
 *   that started) is an override on top of the server data until its action
 *   settles, so a refetch that races the action never flickers it back.
 */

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

export interface ChatListPage {
  items: ChatListItem[];
  nextCursor: string | null;
}

export interface ChatListSnapshot {
  items: readonly ChatListItem[];
  nextCursor: string | null;
  /** The first page arrived (from the server render or a fetch). */
  ready: boolean;
}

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

type Override = Partial<Omit<ChatListItem, "id">>;

export class ChatListStore {
  private server: ChatListItem[] = [];
  private cursor: string | null = null;
  private ready = false;
  /** Items this tab created that the server has not listed yet. */
  private local = new Map<string, ChatListItem>();
  private overrides = new Map<string, Override>();
  private hidden = new Set<string>();
  private listeners = new Set<() => void>();
  private snapshot: ChatListSnapshot = {
    items: [],
    nextCursor: null,
    ready: false,
  };

  /** The archived view lists only archived chats; the main one, none. */
  constructor(private readonly archived = false) {}

  subscribe = (listener: () => void) => {
    this.listeners.add(listener);
    return () => {
      this.listeners.delete(listener);
    };
  };

  getSnapshot = (): ChatListSnapshot => this.snapshot;

  isReady(): boolean {
    return this.ready;
  }

  /**
   * The server-rendered first page, applied during render before anything
   * subscribed (so the server HTML and the hydrated list agree). Silent.
   */
  seed(page: ChatListPage) {
    if (this.ready) {
      return;
    }
    this.server = [...page.items];
    this.cursor = page.nextCursor;
    this.ready = true;
    this.snapshot = this.compute();
  }

  /** The first page, from the server render or a refetch. */
  setFirstPage(page: ChatListPage, { replaceAll = false } = {}) {
    const fetched = page.items;
    const oldest = fetched.at(-1);
    const keep =
      replaceAll || !this.ready || page.nextCursor === null || !oldest
        ? []
        : this.server.filter(
            (item) =>
              !fetched.some((next) => next.id === item.id) &&
              compareChats(item, oldest) > 0,
          );
    this.server = [...fetched, ...keep];
    if (replaceAll || !this.ready || keep.length === 0) {
      this.cursor = page.nextCursor;
    }
    this.ready = true;
    for (const item of fetched) {
      this.local.delete(item.id);
    }
    this.emit();
  }

  /** The next page from "load more". */
  appendPage(page: ChatListPage) {
    const known = new Set(this.server.map((item) => item.id));
    this.server = [
      ...this.server,
      ...page.items.filter((item) => !known.has(item.id)),
    ];
    this.cursor = page.nextCursor;
    this.emit();
  }

  /** A chat this tab just created (shown before the server lists it). */
  addLocal(item: ChatListItem) {
    if (this.archived) {
      return;
    }
    this.local.set(item.id, item);
    this.emit();
  }

  /** Override fields until `clearOverride` (when the action settles). */
  override(id: string, patch: Override) {
    this.overrides.set(id, { ...this.overrides.get(id), ...patch });
    this.emit();
  }

  clearOverride(id: string, keys?: readonly (keyof Override)[]) {
    const current = this.overrides.get(id);
    if (!current) {
      return;
    }
    if (keys) {
      const next = { ...current };
      for (const key of keys) {
        delete next[key];
      }
      if (Object.keys(next).length > 0) {
        this.overrides.set(id, next);
      } else {
        this.overrides.delete(id);
      }
    } else {
      this.overrides.delete(id);
    }
    this.emit();
  }

  /**
   * A change the server already confirmed (the action returned the new
   * state, e.g. the chat's sharing): applied to the server's copy, so there
   * is no override to clear. The next refetch brings the same value.
   */
  update(id: string, patch: Override) {
    let changed = false;
    this.server = this.server.map((item) => {
      if (item.id !== id) {
        return item;
      }
      changed = true;
      return { ...item, ...patch };
    });
    const local = this.local.get(id);
    if (local) {
      changed = true;
      this.local.set(id, { ...local, ...patch });
    }
    if (changed) {
      this.emit();
    }
  }

  /** Hide an item (deleted or archived) until `unhide`. */
  hide(id: string) {
    this.hidden.add(id);
    this.emit();
  }

  unhide(id: string) {
    this.hidden.delete(id);
    this.emit();
  }

  /** Remove an item for good (its deletion was confirmed). */
  forget(id: string) {
    this.server = this.server.filter((item) => item.id !== id);
    this.local.delete(id);
    this.overrides.delete(id);
    this.hidden.delete(id);
    this.emit();
  }

  /** The server's last word on an item, without this tab's overrides. */
  serverItem(id: string): ChatListItem | undefined {
    return this.server.find((item) => item.id === id) ?? this.local.get(id);
  }

  find(id: string): ChatListItem | undefined {
    return this.snapshot.items.find((item) => item.id === id);
  }

  /** Items the server would also list (for the next refetch's size). */
  loadedCount(): number {
    return this.server.length;
  }

  private emit() {
    this.snapshot = this.compute();
    for (const listener of this.listeners) {
      listener();
    }
  }

  private compute(): ChatListSnapshot {
    const merged = new Map<string, ChatListItem>();
    for (const item of this.local.values()) {
      merged.set(item.id, item);
    }
    for (const item of this.server) {
      merged.set(item.id, item);
    }
    const items: ChatListItem[] = [];
    for (const item of merged.values()) {
      if (this.hidden.has(item.id)) {
        continue;
      }
      const override = this.overrides.get(item.id);
      const next = override ? { ...item, ...override } : item;
      if (next.archived !== this.archived) {
        continue;
      }
      items.push(next);
    }
    items.sort(compareChats);
    return { items, nextCursor: this.cursor, ready: this.ready };
  }
}

/** A list item from the JSON the list route returns (dates as strings). */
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
