import { afterEach, describe, expect, it, vi } from "vitest";
import { CreditBalanceStore } from "./balance-store";

const first = { grantedMicros: 500, usedMicros: 0, remainingMicros: 500 };
const later = { grantedMicros: 500, usedMicros: 120, remainingMicros: 380 };

function respond(body: unknown, ok = true) {
  return vi.fn(async () => ({ ok, json: async () => body }) as Response);
}

afterEach(() => {
  vi.unstubAllGlobals();
});

describe("CreditBalanceStore", () => {
  it("refetches when a meter mounts after a turn ended without one", async () => {
    const fetch = respond(later);
    vi.stubGlobal("fetch", fetch);
    vi.stubGlobal("navigator", { onLine: true });
    const store = new CreditBalanceStore();
    await store.refresh();
    expect(fetch).not.toHaveBeenCalled();
    // The phone sheet opens with the page's (older) server value.
    store.seed(first);
    expect(fetch).toHaveBeenCalledTimes(1);
    await vi.waitFor(() => expect(store.get()).toEqual(later));
  });

  it("never fetches before a meter has seeded it (the storyboard)", async () => {
    const fetch = respond(later);
    vi.stubGlobal("fetch", fetch);
    vi.stubGlobal("navigator", { onLine: true });
    await new CreditBalanceStore().refresh();
    expect(fetch).not.toHaveBeenCalled();
  });

  it("keeps a fetched balance when another copy mounts with the same seed", async () => {
    vi.stubGlobal("fetch", respond(later));
    vi.stubGlobal("navigator", { onLine: true });
    const store = new CreditBalanceStore();
    const listener = vi.fn();
    store.subscribe(listener);
    store.seed(first);
    await store.refresh();
    expect(store.get()).toEqual(later);
    // The phone sheet mounts the same slot with the same server value.
    store.seed(first);
    expect(store.get()).toEqual(later);
    // A new server render replaces it.
    const fresh = { ...later };
    store.seed(fresh);
    expect(store.get()).toBe(fresh);
    expect(listener).toHaveBeenCalledTimes(3);
  });

  it("ignores a failed or malformed response", async () => {
    vi.stubGlobal("navigator", { onLine: true });
    const store = new CreditBalanceStore();
    store.seed(first);
    vi.stubGlobal("fetch", respond({ error: "unauthorized" }, false));
    await store.refresh();
    vi.stubGlobal("fetch", respond({ usedMicros: "a lot" }));
    await store.refresh();
    expect(store.get()).toBe(first);
  });
});
