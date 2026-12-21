import { describe, expect, it, vi } from "vitest";
import { MemoryStorage } from "@/lib/sync/client/testing";
import {
  FACTS_NOT_READY,
  readCachedFacts,
  SESSION_FACTS_KEY,
  type SessionFacts,
  SessionFactsStore,
} from "./session-facts";

const USER: SessionFacts = {
  userId: "user-1",
  firstName: "Ada",
  isAdmin: false,
  dictation: true,
  permissionMode: "ask",
};

describe("SessionFactsStore", () => {
  it("is not ready without facts or a copy (and on the server)", () => {
    expect(new SessionFactsStore(null).getSnapshot()).toBe(FACTS_NOT_READY);
    expect(new SessionFactsStore(new MemoryStorage()).getSnapshot()).toBe(
      FACTS_NOT_READY,
    );
  });

  it("starts from the copy the last load kept", () => {
    const storage = new MemoryStorage();
    new SessionFactsStore(storage).receive(USER);
    const view = new SessionFactsStore(storage).getSnapshot();
    expect(view).toMatchObject({
      ready: true,
      firstName: "Ada",
      isAdmin: false,
      dictation: true,
      permission: { mode: "ask" },
      adminMessages: null,
    });
  });

  it("never treats an admin's copy as permission", () => {
    const storage = new MemoryStorage();
    const first = new SessionFactsStore(storage);
    first.receive({ ...USER, isAdmin: true });
    // Facts alone are not enough: the admin text must arrive too.
    expect(first.getSnapshot()).toBe(FACTS_NOT_READY);
    first.receiveAdminMessages({ usage: {} });
    expect(first.getSnapshot()).toMatchObject({
      ready: true,
      isAdmin: true,
      adminMessages: { usage: {} },
    });
    expect(readCachedFacts(storage)?.adminHint).toBe(true);
    // The next load waits for the server.
    expect(new SessionFactsStore(storage).getSnapshot()).toBe(FACTS_NOT_READY);
  });

  it("drops another user's copy", () => {
    const storage = new MemoryStorage();
    new SessionFactsStore(storage).receive(USER);
    const store = new SessionFactsStore(storage);
    const listener = vi.fn();
    store.subscribe(listener);
    store.receive({ ...USER, userId: "user-2", firstName: "Grace" });
    expect(listener).toHaveBeenCalledTimes(1);
    expect(store.getSnapshot()).toMatchObject({ firstName: "Grace" });
    expect(readCachedFacts(storage)?.userId).toBe("user-2");
  });

  it("keeps the snapshot when nothing changed", () => {
    const store = new SessionFactsStore(new MemoryStorage());
    store.receive(USER);
    const view = store.getSnapshot();
    store.receive({ ...USER });
    expect(store.getSnapshot()).toBe(view);
  });

  it("ignores a copy it cannot read", () => {
    const storage = new MemoryStorage();
    storage.setItem(SESSION_FACTS_KEY, "{not json");
    expect(readCachedFacts(storage)).toBeNull();
    storage.setItem(
      SESSION_FACTS_KEY,
      JSON.stringify({ userId: "x", firstName: "y", permissionMode: "nope" }),
    );
    expect(readCachedFacts(storage)).toBeNull();
  });
});
