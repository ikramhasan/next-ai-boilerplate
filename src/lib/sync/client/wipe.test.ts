import { IDBFactory } from "fake-indexeddb";
import { describe, expect, it, vi } from "vitest";
import { listLocalDbUserIds, openLocalDb } from "./local-db";
import { ACTIVE_USER_KEY } from "./tab-channel";
import { MemoryStorage } from "./testing";
import { wipeLocalData } from "./wipe";

async function databaseNames(factory: IDBFactory) {
  return (await factory.databases()).map((db) => db.name).sort();
}

function fakeCaches(names: string[]) {
  const deleted: string[] = [];
  const caches = {
    keys: async () => names,
    delete: async (name: string) => {
      deleted.push(name);
      return true;
    },
  } as unknown as CacheStorage;
  return { caches, deleted };
}

describe("wipeLocalData", () => {
  it("removes every database, pointer, draft and cache, then tells other tabs", async () => {
    const factory = new IDBFactory();
    const storage = new MemoryStorage();
    for (const userId of ["u1", "u2"]) {
      const db = await openLocalDb(userId, { factory, storage });
      db?.close();
    }
    storage.setItem(ACTIVE_USER_KEY, "u2");
    storage.setItem("chat-draft:new", "unsent");
    storage.setItem("chat-draft:abc", "more");
    storage.setItem("theme", "dark");
    storage.setItem("session-facts", "{}");
    const { caches, deleted } = fakeCaches(["pages", "assets"]);
    const postMessage = vi.fn();

    await wipeLocalData({ factory, storage, caches, channel: { postMessage } });

    expect(await databaseNames(factory)).toEqual([]);
    expect(listLocalDbUserIds(storage)).toEqual([]);
    expect(storage.getItem(ACTIVE_USER_KEY)).toBeNull();
    expect(storage.getItem("chat-draft:new")).toBeNull();
    expect(storage.getItem("chat-draft:abc")).toBeNull();
    expect(storage.getItem("session-facts")).toBeNull();
    expect(storage.getItem("theme")).toBe("dark");
    expect(deleted.sort()).toEqual(["assets", "pages"]);
    expect(postMessage).toHaveBeenCalledWith({ type: "wiped" });
  });

  it("deletes the pointer's database even when the index is missing", async () => {
    const factory = new IDBFactory();
    const storage = new MemoryStorage();
    (await openLocalDb("u1", { factory, storage }))?.close();
    storage.clear();
    storage.setItem(ACTIVE_USER_KEY, "u1");
    await wipeLocalData({ factory, storage, caches: null, channel: null });
    expect(await databaseNames(factory)).toEqual([]);
  });

  it("runs every step when others fail, and never throws", async () => {
    const storage = new MemoryStorage();
    storage.setItem("chat-draft:x", "unsent");
    const broken = {
      keys: () => Promise.reject(new Error("no caches")),
    } as unknown as CacheStorage;
    const factory = {
      deleteDatabase: () => {
        throw new Error("no IndexedDB");
      },
    } as unknown as IDBFactory;
    storage.setItem(ACTIVE_USER_KEY, "u1");
    const postMessage = vi.fn(() => {
      throw new Error("closed");
    });
    await expect(
      wipeLocalData({
        factory,
        storage,
        caches: broken,
        channel: { postMessage },
      }),
    ).resolves.toBeUndefined();
    expect(storage.getItem("chat-draft:x")).toBeNull();
    expect(storage.getItem(ACTIVE_USER_KEY)).toBeNull();
    expect(postMessage).toHaveBeenCalled();
  });
});
