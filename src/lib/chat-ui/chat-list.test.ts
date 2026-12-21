import { describe, expect, it, vi } from "vitest";
import {
  type ChatListItem,
  ChatListView,
  chatIdFromPath,
  deriveChatList,
  LIST_PAGE_SIZE,
  type ListSource,
} from "./chat-list";

function item(n: number, extra: Partial<ChatListItem> = {}): ChatListItem {
  const id = `00000000-0000-4000-8000-${String(n).padStart(12, "0")}`;
  return {
    id,
    title: `Chat ${n}`,
    modelId: "claude-sonnet-5" as ChatListItem["modelId"],
    effort: "medium" as ChatListItem["effort"],
    pinned: false,
    archived: false,
    createdAt: "2026-01-01T00:00:00.000Z",
    lastMessageAt: new Date(Date.UTC(2026, 0, 1, 0, 0, n)).toISOString(),
    running: false,
    unread: false,
    sharing: null,
    ...extra,
  };
}

function source(chats: ChatListItem[], extra: Partial<ListSource> = {}) {
  return { loaded: true, synced: true, chats, ...extra };
}

describe("deriveChatList", () => {
  it("splits archived from unarchived chats", () => {
    const chats = [item(1), item(2, { archived: true }), item(3)];
    expect(deriveChatList(source(chats), false, 30).items).toEqual([
      chats[0],
      chats[2],
    ]);
    expect(deriveChatList(source(chats), true, 30).items).toEqual([chats[1]]);
  });

  it("shows a page at a time while rows remain", () => {
    const chats = Array.from({ length: 45 }, (_, index) => item(index));
    const first = deriveChatList(source(chats), false, LIST_PAGE_SIZE);
    expect(first.items).toHaveLength(30);
    expect(first.hasMore).toBe(true);
    expect(first.loadingMore).toBe(false);
    const all = deriveChatList(source(chats), false, 60);
    expect(all.items).toHaveLength(45);
    expect(all.hasMore).toBe(false);
  });

  it("is ready once loaded with rows, or synced", () => {
    expect(deriveChatList(source([], { loaded: false }), false, 30).ready).toBe(
      false,
    );
    const empty = deriveChatList(source([], { synced: false }), false, 30);
    expect(empty.ready).toBe(false);
    expect(empty.hasMore).toBe(true);
    expect(empty.loadingMore).toBe(true);
    expect(
      deriveChatList(source([item(1)], { synced: false }), false, 30).ready,
    ).toBe(true);
    expect(deriveChatList(source([]), false, 30)).toMatchObject({
      ready: true,
      hasMore: false,
    });
  });
});

describe("ChatListView", () => {
  function engineLike(initial: ListSource) {
    let snapshot = initial;
    const listeners = new Set<() => void>();
    return {
      subscribe(listener: () => void) {
        listeners.add(listener);
        return () => listeners.delete(listener);
      },
      getSnapshot: () => snapshot,
      set(next: ListSource) {
        snapshot = next;
        for (const listener of listeners) {
          listener();
        }
      },
    };
  }

  it("keeps the snapshot object until something it shows changes", () => {
    const chats = [item(1), item(2, { archived: true })];
    const engine = engineLike(source(chats));
    const view = new ChatListView(engine, false);
    const first = view.getSnapshot();
    expect(view.getSnapshot()).toBe(first);
    // Only the archived list changed: the sidebar's snapshot holds.
    engine.set(source([chats[0] as ChatListItem, item(3, { archived: true })]));
    expect(view.getSnapshot()).toBe(first);
    engine.set(source([item(4), ...chats]));
    expect(view.getSnapshot()).not.toBe(first);
  });

  it("reveals more from memory and notifies", () => {
    const chats = Array.from({ length: 40 }, (_, index) => item(index));
    const engine = engineLike(source(chats));
    const view = new ChatListView(engine, false);
    const listener = vi.fn();
    const unsubscribe = view.subscribe(listener);
    expect(view.getSnapshot().items).toHaveLength(30);
    view.showMore();
    expect(listener).toHaveBeenCalledTimes(1);
    expect(view.getSnapshot().items).toHaveLength(40);
    view.showMore();
    expect(listener).toHaveBeenCalledTimes(1);
    unsubscribe();
  });
});

describe("chatIdFromPath", () => {
  it("reads a chat's id and nothing else", () => {
    const id = "1b9d6bcd-bbfd-4b2d-9b5d-ab8dfbbd4bed";
    expect(chatIdFromPath(`/chat/${id}`)).toBe(id);
    expect(chatIdFromPath(`/chat/${id.toUpperCase()}`)).toBe(id);
    expect(chatIdFromPath("/")).toBeNull();
    expect(chatIdFromPath("/chat/nope")).toBeNull();
    expect(chatIdFromPath(`/chat/${id}/x`)).toBeNull();
    expect(chatIdFromPath(null)).toBeNull();
  });
});
