import { describe, expect, it, vi } from "vitest";
import type { ToolPermissionMode } from "@/lib/connections/types";
import {
  PermissionModeError,
  PermissionModeStore,
  type SavePermissionMode,
} from "./permission-mode-store";

/** A save the test resolves by hand. */
function manualSave() {
  const calls: {
    mode: ToolPermissionMode;
    resolve: (result: Awaited<ReturnType<SavePermissionMode>>) => void;
  }[] = [];
  const save: SavePermissionMode = (mode) =>
    new Promise((resolve) => calls.push({ mode, resolve }));
  return { save, calls };
}

const flush = () => new Promise((resolve) => setTimeout(resolve, 0));

describe("the permission mode store", () => {
  it("is empty until seeded, and keeps a re-used render's seed", () => {
    const store = new PermissionModeStore();
    expect(store.get()).toEqual({ mode: null, saving: false });
    const render = { mode: "ask" as const };
    store.seed(render);
    expect(store.get().mode).toBe("ask");
    store.receive("bypass");
    // The same render again (a page the router kept): not a new value.
    store.seed(render);
    expect(store.get().mode).toBe("bypass");
    // A new render is.
    store.seed({ mode: "ask" });
    expect(store.get().mode).toBe("ask");
  });

  it("shows a change at once, saves it, and tells other tabs", async () => {
    const onSaved = vi.fn();
    const store = new PermissionModeStore({ onSaved });
    store.seed({ mode: "ask" });
    const { save, calls } = manualSave();
    const listener = vi.fn();
    store.subscribe(listener);
    const done = store.change("bypass", save);
    expect(store.get()).toEqual({ mode: "bypass", saving: true });
    expect(store.isSaving()).toBe(true);
    await flush();
    calls[0]?.resolve({ ok: true });
    await done;
    expect(store.get()).toEqual({ mode: "bypass", saving: false });
    expect(onSaved).toHaveBeenCalledWith("bypass");
    expect(listener).toHaveBeenCalled();
  });

  it("puts the saved mode back when a save fails", async () => {
    const onSaved = vi.fn();
    const store = new PermissionModeStore({ onSaved });
    store.seed({ mode: "ask" });
    const { save, calls } = manualSave();
    const done = store.change("bypass", save);
    await flush();
    calls[0]?.resolve({ ok: false, error: "Too many attempts." });
    await expect(done).rejects.toThrow(PermissionModeError);
    await expect(done).rejects.toMatchObject({
      failure: { code: "refused", message: "Too many attempts." },
    });
    expect(store.get()).toEqual({ mode: "ask", saving: false });
    expect(onSaved).not.toHaveBeenCalled();
  });

  it("treats a save that throws as failed", async () => {
    const store = new PermissionModeStore();
    store.seed({ mode: "ask" });
    await expect(
      store.change("bypass", () => Promise.reject(new Error("fetch failed"))),
    ).rejects.toMatchObject({ failure: { code: "offline" } });
    expect(store.get().mode).toBe("ask");
  });

  it("settles only after every save in flight: a send waits for the switch back", async () => {
    const store = new PermissionModeStore();
    store.seed({ mode: "bypass" });
    const { save, calls } = manualSave();
    const first = store.change("ask", save);
    const second = store.change("bypass", save);
    const third = store.change("ask", save);
    let settled = false;
    store.settled().then(() => {
      settled = true;
    });
    // One at a time, in order.
    await flush();
    expect(calls.map((call) => call.mode)).toEqual(["ask"]);
    calls[0]?.resolve({ ok: true });
    await first;
    await flush();
    calls[1]?.resolve({ ok: true });
    await second;
    await flush();
    expect(settled).toBe(false);
    expect(store.get()).toEqual({ mode: "ask", saving: true });
    calls[2]?.resolve({ ok: true });
    await third;
    await flush();
    expect(settled).toBe(true);
    expect(store.get()).toEqual({ mode: "ask", saving: false });
  });

  it("keeps the latest choice shown when an earlier save fails", async () => {
    const store = new PermissionModeStore();
    store.seed({ mode: "ask" });
    const { save, calls } = manualSave();
    const first = store.change("bypass", save).catch(() => "failed");
    const second = store.change("ask", save);
    await flush();
    calls[0]?.resolve({ ok: false, error: "nope" });
    expect(await first).toBe("failed");
    // The switch back is still being saved: it stays shown.
    expect(store.get()).toEqual({ mode: "ask", saving: true });
    await flush();
    calls[1]?.resolve({ ok: true });
    await second;
    expect(store.get()).toEqual({ mode: "ask", saving: false });
  });

  it("ignores seeds and other tabs while saving", async () => {
    const store = new PermissionModeStore();
    store.seed({ mode: "ask" });
    const { save, calls } = manualSave();
    const done = store.change("bypass", save);
    store.seed({ mode: "ask" });
    store.receive("ask");
    expect(store.get().mode).toBe("bypass");
    await flush();
    calls[0]?.resolve({ ok: true });
    await done;
    await expect(store.settled()).resolves.toBeUndefined();
  });
});
