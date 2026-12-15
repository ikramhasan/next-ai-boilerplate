import { describe, expect, it } from "vitest";
import { type ChatListItem, ChatListStore, compareChats } from "./list-store";

function item(id: string, minute: number, extra: Partial<ChatListItem> = {}) {
  const time = new Date(Date.UTC(2026, 11, 14, 10, minute)).toISOString();
  return {
    id,
    title: id,
    modelId: "claude-opus-5-5",
    effort: "medium",
    pinned: false,
    archived: false,
    createdAt: time,
    lastMessageAt: time,
    running: false,
    unread: false,
    sharing: null,
    ...extra,
  } satisfies ChatListItem;
}

const ids = (store: ChatListStore) =>
  store.getSnapshot().items.map((entry) => entry.id);

describe("ChatListStore", () => {
  it("sorts pinned first, then newest first", () => {
    const store = new ChatListStore();
    store.setFirstPage({
      items: [item("a", 1), item("b", 5), item("c", 3, { pinned: true })],
      nextCursor: null,
    });
    expect(ids(store)).toEqual(["c", "b", "a"]);
  });

  it("keeps older pages when the first page is refetched", () => {
    const store = new ChatListStore();
    store.setFirstPage({
      items: [item("d", 9), item("c", 8)],
      nextCursor: "x",
    });
    store.appendPage({ items: [item("b", 2), item("a", 1)], nextCursor: null });
    // A new chat pushed "c" off the first page; it is older than the
    // refetch reached, so it stays with the loaded pages.
    store.setFirstPage({
      items: [item("e", 10), item("d", 9)],
      nextCursor: "y",
    });
    expect(ids(store)).toEqual(["e", "d", "c", "b", "a"]);
    // A chat gone from inside the refetched range was deleted elsewhere.
    store.setFirstPage({
      items: [item("e", 10), item("c", 8)],
      nextCursor: "z",
    });
    expect(ids(store)).toEqual(["e", "c", "b", "a"]);
  });

  it("shows a chat created here before the server lists it, then the server's", () => {
    const store = new ChatListStore();
    store.setFirstPage({ items: [item("a", 1)], nextCursor: null });
    store.addLocal(item("new", 2, { title: null, running: true }));
    expect(ids(store)).toEqual(["new", "a"]);
    store.setFirstPage({
      items: [item("new", 2, { title: "Hello" }), item("a", 1)],
      nextCursor: null,
    });
    expect(store.find("new")?.title).toBe("Hello");
    expect(ids(store)).toEqual(["new", "a"]);
  });

  it("keeps an optimistic change through a racing refetch until cleared", () => {
    const store = new ChatListStore();
    store.setFirstPage({ items: [item("a", 1)], nextCursor: null });
    store.override("a", { title: "Renamed" });
    store.setFirstPage({ items: [item("a", 1)], nextCursor: null });
    expect(store.find("a")?.title).toBe("Renamed");
    store.clearOverride("a", ["title"]);
    expect(store.find("a")?.title).toBe("a");
  });

  it("moves archived chats out of the main list and into the archived one", () => {
    const main = new ChatListStore(false);
    main.setFirstPage({
      items: [item("a", 1), item("b", 2)],
      nextCursor: null,
    });
    main.override("a", { archived: true });
    expect(ids(main)).toEqual(["b"]);
    const archived = new ChatListStore(true);
    archived.setFirstPage({
      items: [item("a", 1, { archived: true })],
      nextCursor: null,
    });
    expect(ids(archived)).toEqual(["a"]);
  });

  it("hides and forgets deleted chats", () => {
    const store = new ChatListStore();
    store.setFirstPage({
      items: [item("a", 1), item("b", 2)],
      nextCursor: null,
    });
    store.hide("a");
    expect(ids(store)).toEqual(["b"]);
    store.unhide("a");
    expect(ids(store)).toEqual(["b", "a"]);
    store.forget("a");
    expect(ids(store)).toEqual(["b"]);
  });

  it("seeds silently once", () => {
    const store = new ChatListStore();
    let calls = 0;
    store.subscribe(() => {
      calls++;
    });
    store.seed({ items: [item("a", 1)], nextCursor: null });
    store.seed({ items: [item("z", 1)], nextCursor: null });
    expect(calls).toBe(0);
    expect(ids(store)).toEqual(["a"]);
  });

  it("applies a confirmed change to the server's copy", () => {
    const store = new ChatListStore();
    store.setFirstPage({
      items: [item("a", 1), item("b", 2)],
      nextCursor: null,
    });
    store.addLocal(item("new", 3));
    let calls = 0;
    store.subscribe(() => {
      calls++;
    });
    store.update("a", { sharing: "public" });
    store.update("new", { sharing: "restricted" });
    expect(store.find("a")?.sharing).toBe("public");
    expect(store.serverItem("a")?.sharing).toBe("public");
    expect(store.find("new")?.sharing).toBe("restricted");
    expect(store.find("b")?.sharing).toBeNull();
    expect(calls).toBe(2);
    // Unknown chats change nothing and tell no one.
    store.update("missing", { sharing: "public" });
    expect(calls).toBe(2);
    // An override still wins until it is cleared.
    store.override("a", { sharing: null });
    store.update("a", { sharing: "restricted" });
    expect(store.find("a")?.sharing).toBeNull();
    store.clearOverride("a", ["sharing"]);
    expect(store.find("a")?.sharing).toBe("restricted");
  });

  it("compares ties by id so the order is stable", () => {
    expect(compareChats(item("a", 1), item("b", 1))).toBeGreaterThan(0);
  });
});
