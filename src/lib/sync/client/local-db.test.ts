import { IDBFactory } from "fake-indexeddb";
import { describe, expect, it } from "vitest";
import type { ChatBody, SyncChat, SyncMutation } from "@/lib/sync/protocol";
import {
  deleteLocalDb,
  type LocalDb,
  listLocalDbUserIds,
  openLocalDb,
  type PullDelta,
} from "./local-db";

class MemoryStorage implements Storage {
  private map = new Map<string, string>();
  get length() {
    return this.map.size;
  }
  clear() {
    this.map.clear();
  }
  getItem(key: string) {
    return this.map.get(key) ?? null;
  }
  key(index: number) {
    return [...this.map.keys()][index] ?? null;
  }
  removeItem(key: string) {
    this.map.delete(key);
  }
  setItem(key: string, value: string) {
    this.map.set(key, value);
  }
}

function uuid(n: number) {
  return `00000000-0000-4000-8000-${n.toString(16).padStart(12, "0")}`;
}

function chat(n: number, extra: Partial<SyncChat> = {}): SyncChat {
  return {
    id: uuid(n),
    title: `Chat ${n}`,
    modelId: "claude-opus-5-6",
    effort: "medium",
    pinned: false,
    archived: false,
    createdAt: "2026-12-14T10:00:00.000Z",
    lastMessageAt: "2026-12-14T10:00:00.000Z",
    running: false,
    unread: false,
    sharing: null,
    version: n,
    contentVersion: 1,
    ...extra,
  };
}

function body(n: number, contentVersion: number, text = "hi"): ChatBody {
  return {
    chat: chat(n, { contentVersion }),
    messages: [
      { id: uuid(500 + n), role: "user", parts: [{ type: "text", text }] },
    ],
    activeRunId: null,
    branches: {},
    feedback: {},
    branchedFrom: null,
  } as ChatBody;
}

function delta(extra: Partial<PullDelta>): PullDelta {
  return {
    since: 0,
    cursor: 0,
    epoch: "1.a",
    reset: false,
    chats: [],
    deleted: [],
    ...extra,
  };
}

const rename = (n: number): SyncMutation => ({
  id: uuid(900 + n),
  name: "chat.rename",
  args: { chatId: uuid(n), title: `Renamed ${n}` },
});

async function open(
  factory: IDBFactory,
  storage: Storage,
  extra: Parameters<typeof openLocalDb>[1] = {},
): Promise<LocalDb> {
  const db = await openLocalDb("u1", { factory, storage, ...extra });
  if (!db) {
    throw new Error("did not open");
  }
  return db;
}

describe("openLocalDb", () => {
  it("resolves null without IndexedDB", async () => {
    expect(
      await openLocalDb("u1", {
        factory: undefined as unknown as IDBFactory,
        storage: null,
      }),
    ).toBeNull();
  });

  it("resolves null when the open never answers", async () => {
    const hanging = {
      open: () => ({}) as IDBOpenDBRequest,
    } as unknown as IDBFactory;
    expect(
      await openLocalDb("u1", {
        factory: hanging,
        storage: null,
        timeoutMs: 20,
      }),
    ).toBeNull();
  });

  it("keeps the outbox and drops the rest on an upgrade", async () => {
    const factory = new IDBFactory();
    const storage = new MemoryStorage();
    const v1 = await open(factory, storage, { schemaVersion: 1 });
    await v1.persistPull(delta({ cursor: 3, chats: [chat(1), chat(3)] }));
    await v1.putBody(body(1, 1));
    await v1.enqueue(rename(1));
    v1.close();
    const v2 = await open(factory, storage, { schemaVersion: 2 });
    const contents = await v2.loadAll();
    expect(contents.chats).toEqual([]);
    expect(contents.cursor).toBe(0);
    expect(contents.epoch).toBeNull();
    expect(contents.outbox.map((entry) => entry.mutation)).toEqual([rename(1)]);
    expect(await v2.getBody(uuid(1))).toBeUndefined();
    v2.close();
  });

  it("lists, and forgets, the users with a database", async () => {
    const factory = new IDBFactory();
    const storage = new MemoryStorage();
    (await open(factory, storage)).close();
    expect(listLocalDbUserIds(storage)).toEqual(["u1"]);
    await deleteLocalDb("u1", { factory, storage });
    expect(listLocalDbUserIds(storage)).toEqual([]);
    expect((await open(factory, storage)).userId).toBe("u1");
  });

  it("closes for a newer version and reports it", async () => {
    const factory = new IDBFactory();
    const storage = new MemoryStorage();
    let reported = 0;
    await open(factory, storage, { onVersionChange: () => reported++ });
    const newer = await open(factory, storage, { schemaVersion: 1000 });
    expect(reported).toBe(1);
    newer.close();
  });
});

describe("persistPull", () => {
  it("applies in order, skips what it has, refuses a gap", async () => {
    const db = await open(new IDBFactory(), new MemoryStorage());
    expect(await db.persistPull(delta({ since: 2, cursor: 4 }))).toBe("gap");
    expect(
      await db.persistPull(delta({ cursor: 4, chats: [chat(1), chat(4)] })),
    ).toBe("applied");
    expect(await db.persistPull(delta({ since: 1, cursor: 3 }))).toBe(
      "skipped",
    );
    expect(await db.persistPull(delta({ since: 5, cursor: 9 }))).toBe("gap");
    expect(
      await db.persistPull(
        delta({ since: 4, cursor: 6, chats: [chat(6)], deleted: [uuid(1)] }),
      ),
    ).toBe("applied");
    const contents = await db.loadAll();
    expect(contents.cursor).toBe(6);
    expect(contents.chats.map((row) => row.id).sort()).toEqual([
      uuid(4),
      uuid(6),
    ]);
  });

  it("clears chats and bodies on a reset or a new epoch", async () => {
    const db = await open(new IDBFactory(), new MemoryStorage());
    await db.persistPull(delta({ cursor: 2, chats: [chat(1), chat(2)] }));
    await db.putBody(body(1, 1));
    expect(
      await db.persistPull(delta({ since: 2, cursor: 5, epoch: "1.b" })),
    ).toBe("gap");
    await db.persistPull(
      delta({ cursor: 1, epoch: "1.b", chats: [chat(1, { version: 1 })] }),
    );
    const contents = await db.loadAll();
    expect(contents.epoch).toBe("1.b");
    expect(contents.chats.map((row) => row.id)).toEqual([uuid(1)]);
    expect(await db.getBody(uuid(1))).toBeUndefined();
    await db.persistPull(
      delta({
        since: 1,
        cursor: 3,
        epoch: "1.b",
        reset: true,
        chats: [chat(3)],
      }),
    );
    expect((await db.loadAll()).chats.map((row) => row.id)).toEqual([uuid(3)]);
  });

  it("deletes a deleted chat's body", async () => {
    const db = await open(new IDBFactory(), new MemoryStorage());
    await db.persistPull(delta({ cursor: 1, chats: [chat(1)] }));
    await db.putBody(body(1, 1));
    await db.persistPull(delta({ since: 1, cursor: 2, deleted: [uuid(1)] }));
    expect(await db.getBody(uuid(1))).toBeUndefined();
  });

  it("does not let an older rewrite replace a newer state", async () => {
    const db = await open(new IDBFactory(), new MemoryStorage());
    await db.persistPull(delta({ cursor: 5, chats: [chat(5)] }));
    expect(
      await db.rewriteAll({ cursor: 3, epoch: "1.a", chats: [chat(1)] }),
    ).toBe(false);
    expect(
      await db.rewriteAll({ cursor: 7, epoch: "1.a", chats: [chat(7)] }),
    ).toBe(true);
    const contents = await db.loadAll();
    expect(contents.cursor).toBe(7);
    expect(contents.chats.map((row) => row.id)).toEqual([uuid(7)]);
  });

  /*
   * Two tabs pull the same feed at their own pace and write in any order.
   * Whatever the order, the database ends at the highest cursor and never
   * holds a chat deleted at or below its cursor.
   */
  it("ends at the highest cursor with two tabs writing in any order", async () => {
    for (let seed = 1; seed <= 25; seed++) {
      await twoTabs(seed);
    }
  });
});

/** A feed like `sync_state`: every id has the version of its last change. */
class Feed {
  live = new Map<string, SyncChat>();
  tombstones = new Map<string, number>();
  head = 0;
  private nextId = 1;

  add() {
    this.head += 1;
    const row = chat(this.nextId++, { version: this.head });
    this.live.set(row.id, row);
  }

  remove(index: number) {
    const id = [...this.live.keys()][index];
    if (id) {
      this.head += 1;
      this.live.delete(id);
      this.tombstones.set(id, this.head);
    }
  }

  pull(since: number): PullDelta {
    return {
      ...delta({ since, cursor: this.head }),
      chats: [...this.live.values()].filter((row) => row.version > since),
      deleted: [...this.tombstones]
        .filter(([, version]) => version > since)
        .map(([id]) => id),
    };
  }
}

/** A tab: its own pulls and memory, writing to the shared database. */
class Tab {
  cursor = 0;
  rows = new Map<string, SyncChat>();

  constructor(readonly db: LocalDb) {}

  async pull(feed: Feed): Promise<unknown> {
    const pulled = feed.pull(this.cursor);
    for (const row of pulled.chats) {
      this.rows.set(row.id, row);
    }
    for (const id of pulled.deleted) {
      this.rows.delete(id);
    }
    this.cursor = pulled.cursor;
    const snapshot = {
      cursor: this.cursor,
      epoch: "1.a",
      chats: [...this.rows.values()],
    };
    const outcome = await this.db.persistPull(pulled);
    return outcome === "gap" ? this.db.rewriteAll(snapshot) : outcome;
  }
}

async function twoTabs(seed: number) {
  let state = seed;
  const random = () => {
    state = (state * 1103515245 + 12345) % 2147483648;
    return state / 2147483648;
  };
  const factory = new IDBFactory();
  const storage = new MemoryStorage();
  const tabs = [
    new Tab(await open(factory, storage)),
    new Tab(await open(factory, storage)),
  ] as const;
  const feed = new Feed();
  const writes: Promise<unknown>[] = [];
  for (let step = 0; step < 40; step++) {
    const roll = random();
    if (roll < 0.4) {
      feed.add();
    } else if (roll < 0.55) {
      feed.remove(Math.floor(random() * feed.live.size));
    } else {
      writes.push(tabs[random() < 0.5 ? 0 : 1].pull(feed));
      if (random() < 0.5) {
        await Promise.all(writes.splice(0));
      }
    }
  }
  await Promise.all(writes);
  const contents = await tabs[0].db.loadAll();
  expect(contents.cursor, `seed ${seed}`).toBe(
    Math.max(tabs[0].cursor, tabs[1].cursor),
  );
  for (const row of contents.chats) {
    const tombstone = feed.tombstones.get(row.id);
    expect(
      tombstone === undefined || tombstone > contents.cursor,
      `seed ${seed}: resurrected`,
    ).toBe(true);
  }
  for (const tab of tabs) {
    tab.db.close();
  }
}

describe("bodies", () => {
  it("never replaces a newer body with an older one", async () => {
    const db = await open(new IDBFactory(), new MemoryStorage());
    expect(await db.putBody(body(1, 3, "new"))).toBe(true);
    expect(await db.putBody(body(1, 2, "old"))).toBe(false);
    expect((await db.getBody(uuid(1)))?.chat.contentVersion).toBe(3);
    expect(await db.putBody(body(1, 3, "same"))).toBe(true);
    await db.deleteBody(uuid(1));
    expect(await db.getBody(uuid(1))).toBeUndefined();
  });

  it("evicts the least recently used past the limits, never protected ones", async () => {
    let time = 0;
    const db = await open(new IDBFactory(), new MemoryStorage(), {
      now: () => time,
    });
    for (let n = 1; n <= 5; n++) {
      time = n;
      await db.putBody(body(n, 1));
    }
    time = 10;
    await db.getBody(uuid(1));
    expect(await db.evictBodies({ maxCount: 3, protect: [uuid(2)] })).toBe(2);
    expect(await db.countBodies()).toBe(3);
    expect(await db.getBody(uuid(1))).toBeDefined();
    expect(await db.getBody(uuid(2))).toBeDefined();
    expect(await db.getBody(uuid(3))).toBeUndefined();
    expect(await db.getBody(uuid(4))).toBeUndefined();
    const size = JSON.stringify(body(5, 1)).length;
    expect(await db.evictBodies({ maxBytes: size * 2 })).toBe(1);
  });
});

describe("outbox", () => {
  it("queues, peeks oldest first, updates and removes", async () => {
    const db = await open(new IDBFactory(), new MemoryStorage());
    const keys = [
      await db.enqueue(rename(1)),
      await db.enqueue(rename(2)),
      await db.enqueue(rename(3)),
    ];
    expect(await db.count()).toBe(3);
    const two = await db.peek(2);
    expect(two.map((entry) => entry.mutation)).toEqual([rename(1), rename(2)]);
    expect(two.map((entry) => entry.key)).toEqual(keys.slice(0, 2));
    const [firstKey] = keys;
    if (firstKey === undefined) {
      throw new Error("no key");
    }
    await db.update(firstKey, { mutation: rename(1), failures: 2 });
    expect((await db.peek(1))[0]?.failures).toBe(2);
    await db.remove(keys.slice(0, 2));
    expect((await db.peek()).map((entry) => entry.mutation)).toEqual([
      rename(3),
    ]);
    // An entry another tab already removed stays removed.
    await db.update(firstKey, { mutation: rename(1), failures: 3 });
    expect(await db.count()).toBe(1);
  });
});
