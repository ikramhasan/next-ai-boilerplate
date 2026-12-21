import { IDBFactory } from "fake-indexeddb";
import { describe, expect, it, vi } from "vitest";
import type { SyncChat } from "@/lib/sync/protocol";
import type { SyncEngineDeps } from "./engine-deps";
import { listLocalDbUserIds, openLocalDb } from "./local-db";
import { createReplica } from "./replica";
import { viewOf } from "./replica-view";
import { createSyncEngine, type SyncEngine } from "./sync-engine";
import { ACTIVE_USER_KEY } from "./tab-channel";
import {
  ChannelHub,
  chat,
  FakeLocks,
  FakeSyncServer,
  ManualClock,
  MemoryStorage,
  settle,
  uuid,
} from "./testing";

interface World {
  server: FakeSyncServer;
  clock: ManualClock;
  storage: MemoryStorage;
  factory: IDBFactory;
  hub: ChannelHub;
  locks: FakeLocks;
  online: { value: boolean; listeners: Set<() => void> };
}

function world(): World {
  return {
    server: new FakeSyncServer(),
    clock: new ManualClock(),
    storage: new MemoryStorage(),
    factory: new IDBFactory(),
    hub: new ChannelHub(),
    locks: new FakeLocks(),
    online: { value: true, listeners: new Set() },
  };
}

let ids = 0;

function engine(w: World, extra: SyncEngineDeps = {}): SyncEngine {
  return createSyncEngine({
    fetch: w.server.fetch,
    now: w.clock.now,
    setTimeout: w.clock.setTimeout,
    clearTimeout: w.clock.clearTimeout,
    random: () => 0.5,
    randomUUID: () => uuid(10_000 + ++ids),
    indexedDB: w.factory,
    locks: w.locks,
    createChannel: w.hub.create,
    storage: w.storage,
    isOnline: () => w.online.value,
    isVisible: () => true,
    onVisible: () => () => undefined,
    onOnline: (callback) => {
      w.online.listeners.add(callback);
      return () => w.online.listeners.delete(callback);
    },
    ...extra,
  });
}

/** The server's rows as the list shows them. */
function serverView(server: FakeSyncServer): readonly SyncChat[] {
  return viewOf(createReplica({ chats: server.rows.values() }), 0);
}

async function until(check: () => boolean, clock?: ManualClock) {
  for (let round = 0; round < 300; round++) {
    if (check()) {
      return;
    }
    await settle(5);
    if (clock && round % 5 === 4) {
      await clock.advance(5000);
    }
  }
  throw new Error("condition never held");
}

async function dbContents(w: World, userId = "u1") {
  const db = await openLocalDb(userId, {
    factory: w.factory,
    storage: new MemoryStorage(),
  });
  if (!db) {
    throw new Error("no database");
  }
  const contents = await db.loadAll();
  db.close();
  return contents;
}

function seedServer(server: FakeSyncServer, count: number) {
  for (let n = 1; n <= count; n++) {
    server.change(chat(n));
  }
}

describe("sync engine", () => {
  it("pulls, shows and persists the list", async () => {
    const w = world();
    seedServer(w.server, 3);
    const e = engine(w);
    await e.start();
    expect(e.getSnapshot().loaded).toBe(true);
    await until(() => e.getSnapshot().synced);
    expect(e.getSnapshot().chats).toEqual(serverView(w.server));
    expect(e.getSnapshot().userId).toBe("u1");
    expect(w.storage.getItem(ACTIVE_USER_KEY)).toBe("u1");
    await until(() => listLocalDbUserIds(w.storage).includes("u1"));
    e.stop();
    await settle();
    const contents = await dbContents(w);
    expect(contents.cursor).toBe(3);
    expect(contents.chats).toHaveLength(3);
  });

  it("renders from the database before the first answer", async () => {
    const w = world();
    seedServer(w.server, 2);
    const first = engine(w);
    await first.start();
    await until(() => first.getSnapshot().synced);
    first.stop();
    await settle();

    let release: () => void = () => undefined;
    w.server.gate = new Promise((resolve) => {
      release = resolve;
    });
    w.server.change(chat(3));
    const second = engine(w);
    await second.start();
    const snapshot = second.getSnapshot();
    expect(snapshot.loaded).toBe(true);
    expect(snapshot.synced).toBe(false);
    expect(snapshot.chats.map((row) => row.id)).toEqual([uuid(2), uuid(1)]);
    release();
    await until(() => second.getSnapshot().synced);
    expect(second.getSnapshot().chats).toHaveLength(3);
    second.stop();
  });

  it("starts offline and recovers when the browser is online", async () => {
    const w = world();
    seedServer(w.server, 2);
    w.server.offline = true;
    const e = engine(w);
    await e.start();
    await until(() => e.getSnapshot().offline);
    expect(e.getSnapshot().synced).toBe(false);
    w.server.offline = false;
    for (const listener of w.online.listeners) {
      listener();
    }
    await until(() => e.getSnapshot().synced);
    expect(e.getSnapshot().offline).toBe(false);
    expect(e.getSnapshot().chats).toHaveLength(2);
    e.stop();
  });

  it("retries a failed pull with backoff", async () => {
    const w = world();
    seedServer(w.server, 1);
    w.server.offline = true;
    const e = engine(w);
    await e.start();
    await until(() => e.getSnapshot().offline);
    w.server.offline = false;
    await w.clock.advance(2000);
    await until(() => e.getSnapshot().synced);
    e.stop();
  });

  it("wipes another user's replica and never sends its queue", async () => {
    const w = world();
    seedServer(w.server, 2);
    const first = engine(w);
    await first.start();
    await until(() => first.getSnapshot().synced);
    first.stop();
    // u1's edit, queued while offline, still in the outbox.
    const db = await openLocalDb("u1", {
      factory: w.factory,
      storage: w.storage,
    });
    await db?.enqueue({
      id: uuid(9000),
      name: "chat.rename",
      args: { chatId: uuid(1), title: "Mine" },
    });
    db?.close();

    w.server.userId = "u2";
    let release: () => void = () => undefined;
    w.server.gate = new Promise((resolve) => {
      release = resolve;
    });
    const second = engine(w);
    await second.start();
    expect(second.getSnapshot().pending).toBe(1);
    // Coming online before the first answer must not send the queue: no
    // pull has said whose it is yet.
    for (const listener of w.online.listeners) {
      listener();
    }
    await settle();
    release();
    await until(() => second.getSnapshot().synced);
    await settle();
    expect(second.getSnapshot().userId).toBe("u2");
    expect(second.getSnapshot().pending).toBe(0);
    expect(w.server.pushes).toEqual([]);
    expect(w.storage.getItem(ACTIVE_USER_KEY)).toBe("u2");
    await until(() => !listLocalDbUserIds(w.storage).includes("u1"));
    const old = await dbContents(w, "u1");
    expect(old.outbox).toEqual([]);
    expect(old.chats).toEqual([]);
    second.stop();
  });

  it("wipes everything on a 401", async () => {
    const w = world();
    seedServer(w.server, 2);
    const first = engine(w);
    await first.start();
    await until(() => first.getSnapshot().synced);
    first.stop();
    w.storage.setItem("chat-draft:new", "unsent");

    w.server.unauthorized = true;
    const second = engine(w);
    const unauthorized = vi.fn();
    second.on("unauthorized", unauthorized);
    await second.start();
    expect(second.getSnapshot().chats).toHaveLength(2);
    await until(() => unauthorized.mock.calls.length === 1);
    expect(second.getSnapshot().chats).toEqual([]);
    expect(second.getSnapshot().userId).toBeNull();
    expect(w.storage.getItem(ACTIVE_USER_KEY)).toBeNull();
    expect(w.storage.getItem("chat-draft:new")).toBeNull();
    expect(listLocalDbUserIds(w.storage)).toEqual([]);
    expect((await dbContents(w)).chats).toEqual([]);
  });

  it("keeps nothing on the device when persistence is off", async () => {
    const w = world();
    seedServer(w.server, 2);
    const first = engine(w);
    await first.start();
    await until(() => first.getSnapshot().synced);
    first.stop();

    w.server.persist = false;
    const second = engine(w);
    await second.start();
    await until(() => second.getSnapshot().synced);
    await until(() => w.storage.getItem(ACTIVE_USER_KEY) === null);
    expect(second.getSnapshot().chats).toHaveLength(2);
    await until(() => !listLocalDbUserIds(w.storage).includes("u1"));
    expect((await dbContents(w)).chats).toEqual([]);
    second.stop();
  });

  it("starts over on a new epoch", async () => {
    const w = world();
    seedServer(w.server, 3);
    const e = engine(w);
    await e.start();
    await until(() => e.getSnapshot().synced);
    w.server.epoch = "1.b";
    w.server.remove(uuid(2));
    w.server.change(chat(4));
    await e.requestPull("test");
    expect(e.getSnapshot().chats).toEqual(serverView(w.server));
    expect(w.server.pulls.at(-1)).toBe(0);
    await until(() => w.server.pulls.length > 0);
    e.stop();
    await settle();
    const contents = await dbContents(w);
    expect(contents.epoch).toBe("1.b");
    expect(contents.chats.map((row) => row.id).sort()).toEqual(
      [uuid(1), uuid(3), uuid(4)].sort(),
    );
  });

  it("asks for a reload when the server speaks a newer protocol", async () => {
    const w = world();
    seedServer(w.server, 1);
    w.server.epoch = "2.a";
    const e = engine(w);
    const upgrade = vi.fn();
    e.on("upgrade-required", upgrade);
    await e.start();
    await until(() => upgrade.mock.calls.length === 1);
    expect(e.getSnapshot().chats).toEqual([]);
    e.stop();
  });

  it("shows an edit at once and never flickers it back", async () => {
    const w = world();
    seedServer(w.server, 5);
    // Small pages: the push's pull has `more`, so confirmation alone is
    // not enough to drop the edit.
    w.server.pageSize = 2;
    const e = engine(w);
    await e.start();
    await until(() => e.getSnapshot().synced);
    for (let n = 6; n <= 9; n++) {
      w.server.change(chat(n));
    }
    const titles: (string | null | undefined)[] = [];
    e.subscribe(() => {
      titles.push(
        e.getSnapshot().chats.find((row) => row.id === uuid(1))?.title,
      );
    });
    e.mutate({
      name: "chat.rename",
      args: { chatId: uuid(1), title: "  Renamed   chat " },
    });
    expect(e.getSnapshot().chats.find((row) => row.id === uuid(1))?.title).toBe(
      "Renamed chat",
    );
    await until(() => e.getSnapshot().pending === 0 && e.getSnapshot().synced);
    const first = titles.indexOf("Renamed chat");
    expect(first).toBeGreaterThanOrEqual(0);
    expect(titles.slice(first).every((title) => title === "Renamed chat")).toBe(
      true,
    );
    expect(w.server.rows.get(uuid(1))?.title).toBe("Renamed chat");
    expect(e.getSnapshot().chats).toEqual(serverView(w.server));
    e.stop();
  });

  it("rolls back a refused edit and reports it", async () => {
    const w = world();
    seedServer(w.server, 2);
    const e = engine(w);
    await e.start();
    await until(() => e.getSnapshot().synced);
    w.server.refuse = (mutation) => ({
      id: mutation.id,
      ok: false,
      code: "invalid",
    });
    const refused = vi.fn();
    e.on("refused", refused);
    e.mutate({ name: "chat.pin", args: { chatId: uuid(1), pinned: true } });
    expect(e.getSnapshot().chats[0]?.pinned).toBe(true);
    await until(() => refused.mock.calls.length === 1);
    expect(refused.mock.calls[0]?.[1]).toBe("invalid");
    expect(e.getSnapshot().pending).toBe(0);
    expect(e.getSnapshot().chats.some((row) => row.pinned)).toBe(false);
    e.stop();
    await settle();
    expect((await dbContents(w)).outbox).toEqual([]);
  });

  it("drops an edit after 8 server errors and sends the next one", async () => {
    const w = world();
    seedServer(w.server, 2);
    const e = engine(w);
    await e.start();
    await until(() => e.getSnapshot().synced);
    const refused = vi.fn();
    e.on("refused", refused);
    const poisoned = e.mutate({
      name: "chat.pin",
      args: { chatId: uuid(1), pinned: true },
    });
    w.server.failPushWith = (mutation) =>
      mutation.id === poisoned ? 500 : null;
    e.mutate({
      name: "chat.rename",
      args: { chatId: uuid(2), title: "Next" },
    });
    await until(() => refused.mock.calls.length === 1, w.clock);
    expect(refused.mock.calls[0]?.[1]).toBe("failed");
    await until(() => e.getSnapshot().pending === 0, w.clock);
    expect(w.server.rows.get(uuid(2))?.title).toBe("Next");
    expect(w.server.rows.get(uuid(1))?.pinned).toBe(false);
    const attempts = w.server.pushes.filter((batch) =>
      batch.some((mutation) => mutation.id === poisoned),
    );
    expect(attempts).toHaveLength(8);
    e.stop();
  });

  it("keeps two tabs in step: one stream, edits sent once", async () => {
    const w = world();
    seedServer(w.server, 2);
    const a = engine(w);
    const b = engine(w);
    await Promise.all([a.start(), b.start()]);
    await until(() => a.getSnapshot().synced && b.getSnapshot().synced);
    await settle();
    expect(w.server.eventConnections).toBe(1);

    // A change elsewhere: the leader's poke reaches both tabs.
    w.server.change(chat(3));
    w.server.poke();
    await until(
      () =>
        a.getSnapshot().chats.length === 3 &&
        b.getSnapshot().chats.length === 3,
    );

    const id = b.mutate({
      name: "chat.archive",
      args: { chatId: uuid(1), archived: true },
    });
    await until(
      () => a.getSnapshot().pending === 0 && b.getSnapshot().pending === 0,
      w.clock,
    );
    await until(
      () =>
        a.getSnapshot().chats.find((row) => row.id === uuid(1))?.archived ===
        true,
      w.clock,
    );
    const sent = w.server.pushes
      .flat()
      .filter((mutation) => mutation.id === id);
    expect(sent).toHaveLength(1);
    expect(a.getSnapshot().chats).toEqual(serverView(w.server));
    expect(b.getSnapshot().chats).toEqual(serverView(w.server));

    // The leader stops: the other tab takes the stream over.
    const leaderCount = w.server.eventConnections;
    a.stop();
    await until(() => w.server.eventConnections > leaderCount);
    b.stop();
  });

  it("opens the events stream only after its delay", async () => {
    const w = world();
    seedServer(w.server, 1);
    const e = engine(w, { eventsDelayMs: 3000 });
    await e.start();
    await until(() => e.getSnapshot().synced);
    await settle();
    expect(w.server.eventConnections).toBe(0);
    await w.clock.advance(3000);
    await until(() => w.server.eventConnections === 1);
    e.stop();
  });

  it("reconnects the events stream when the server ends it", async () => {
    const w = world();
    seedServer(w.server, 1);
    const e = engine(w);
    await e.start();
    await until(
      () => e.getSnapshot().synced && w.server.eventConnections === 1,
    );
    const pulls = w.server.pulls.length;
    await w.clock.advance(5000);
    w.server.endStreams();
    await until(() => w.server.eventConnections === 2);
    await until(() => w.server.pulls.length > pulls);
    e.stop();
  });

  it("loads bodies from memory, disk, then the network", async () => {
    const w = world();
    seedServer(w.server, 2);
    const e = engine(w);
    await e.start();
    await until(() => e.getSnapshot().synced);
    const body = await e.loadBody(uuid(1));
    expect(body?.chat.id).toBe(uuid(1));
    expect(e.peekBody(uuid(1))).toBe(body);
    expect(await e.loadBody(uuid(99))).toBeNull();

    const changed = vi.fn();
    e.on("content-changed", changed);
    const row = w.server.rows.get(uuid(1));
    if (!row) {
      throw new Error("no row");
    }
    w.server.change({ ...row, contentVersion: 2 });
    await e.requestPull("test");
    expect(changed).toHaveBeenCalledWith(uuid(1));
    expect(e.isBodyStale(uuid(1))).toBe(true);
    await e.refreshStaleBodies(5);
    expect(e.isBodyStale(uuid(1))).toBe(false);
    expect(e.peekBody(uuid(1))?.chat.contentVersion).toBe(2);
    e.stop();
    await settle();

    const second = engine(w);
    await second.start();
    expect(second.peekBody(uuid(1))).toBeUndefined();
    w.server.offline = true;
    expect((await second.loadLocalBody(uuid(1)))?.chat.contentVersion).toBe(2);
    expect(await second.loadLocalBody(uuid(2))).toBeUndefined();
    expect((await second.loadBody(uuid(1)))?.chat.contentVersion).toBe(2);
    await expect(second.loadBody(uuid(2))).rejects.toThrow();
    second.stop();
  });

  it("fetches ahead only chats the server has listed", async () => {
    const w = world();
    seedServer(w.server, 1);
    const asked: string[] = [];
    const e = engine(w, {
      fetch: (input, init) => {
        const url = String(input);
        if (url.includes("/api/chats/")) {
          asked.push(url.slice(url.lastIndexOf("/") + 1));
        }
        return w.server.fetch(input, init);
      },
    });
    await e.start();
    await until(() => e.getSnapshot().synced);
    // Started in this tab, its first message not saved yet.
    e.addLocalChat(chat(7));
    e.prefetchBody(uuid(7));
    e.prefetchBody(uuid(1));
    await until(() => e.peekBody(uuid(1)) !== undefined);
    expect(asked).toEqual([uuid(1)]);
    e.stop();
  });

  it("drops a deleted chat's body and reports ended runs", async () => {
    const w = world();
    seedServer(w.server, 2);
    w.server.change(chat(3, { running: true }));
    const e = engine(w);
    await e.start();
    await until(() => e.getSnapshot().synced);
    await e.loadBody(uuid(1));
    const deleted = vi.fn();
    const ended = vi.fn();
    e.on("chat-deleted", deleted);
    e.on("run-ended", ended);
    w.server.remove(uuid(1));
    w.server.change(chat(3, { running: false }));
    await e.requestPull("test");
    expect(deleted).toHaveBeenCalledWith(uuid(1));
    expect(ended).toHaveBeenCalledWith(uuid(3));
    expect(e.peekBody(uuid(1))).toBeUndefined();
    e.stop();
  });

  it("shows seeded rows before the first pull", async () => {
    const w = world();
    seedServer(w.server, 2);
    let release: () => void = () => undefined;
    w.server.gate = new Promise((resolve) => {
      release = resolve;
    });
    const e = engine(w);
    e.seed([...w.server.rows.values()]);
    expect(e.getSnapshot().loaded).toBe(true);
    expect(e.getSnapshot().chats).toHaveLength(2);
    await e.start();
    expect(e.getSnapshot().chats).toHaveLength(2);
    release();
    await until(() => e.getSnapshot().synced);
    expect(e.getSnapshot().chats).toEqual(serverView(w.server));
    e.stop();
  });

  it("behaves the same when the database does not open", async () => {
    const run = async (openDb?: SyncEngineDeps["openDb"]) => {
      const w = world();
      seedServer(w.server, 4);
      const e = engine(w, openDb ? { openDb } : {});
      const seen: unknown[] = [];
      e.subscribe(() => {
        const { chats, pending, synced, offline } = e.getSnapshot();
        seen.push({ chats, pending, synced, offline });
      });
      await e.start();
      await until(() => e.getSnapshot().synced);
      e.mutate({ name: "chat.pin", args: { chatId: uuid(2), pinned: true } });
      await until(() => e.getSnapshot().pending === 0);
      w.server.remove(uuid(3));
      await e.requestPull("test");
      const body = await e.loadBody(uuid(1));
      e.stop();
      return { seen, final: e.getSnapshot(), body };
    };
    const withDb = await run();
    const without = await run(async () => null);
    expect(without.final).toEqual(withDb.final);
    expect(without.seen).toEqual(withDb.seen);
    expect(without.body).toEqual(withDb.body);
  });
});
