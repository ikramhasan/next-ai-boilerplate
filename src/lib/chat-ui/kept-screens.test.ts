import { describe, expect, it } from "vitest";
import {
  dropChat,
  findScreen,
  type KeepContext,
  type KeptScreens,
  NO_SCREENS,
  type ScreenTarget,
  showScreen,
  startScreen,
  trimScreens,
  visibleScreen,
} from "./kept-screens";

function context(
  options: {
    maxScreens?: number;
    maxHiddenWeight?: number;
    busy?: string[];
    weights?: Record<string, number>;
  } = {},
): KeepContext & { server: boolean } {
  return {
    limits: {
      maxScreens: options.maxScreens ?? 4,
      maxHiddenWeight: options.maxHiddenWeight ?? 1000,
    },
    busy: (chatId) => options.busy?.includes(chatId) ?? false,
    weight: (chatId) => options.weights?.[chatId] ?? 10,
    server: false,
  };
}

function walk(
  targets: ScreenTarget[],
  ctx = context(),
  start: KeptScreens = NO_SCREENS,
): KeptScreens {
  // As the area does: show, then trim once idle.
  return targets.reduce(
    (state, target) => trimScreens(showScreen(state, target, ctx), ctx),
    start,
  );
}

const chat = (chatId: string): ScreenTarget => ({ chatId });
const keys = (state: KeptScreens) => state.screens.map((screen) => screen.key);

describe("showScreen", () => {
  it("keeps the screens in the order they were made and shows the last one", () => {
    const state = walk([chat("a"), chat("b"), chat("c"), chat("a")]);
    expect(keys(state)).toEqual(["chat:a", "chat:b", "chat:c"]);
    expect(visibleScreen(state)?.chatId).toBe("a");
  });

  it("returns the same state when the target is already on view", () => {
    const state = walk([chat("a"), chat("b")]);
    expect(showScreen(state, chat("b"), context())).toBe(state);
  });

  it("drops the least recently shown beyond the limit", () => {
    const state = walk(
      [chat("a"), chat("b"), chat("c"), chat("a"), chat("d")],
      context({ maxScreens: 3 }),
    );
    // b was shown longest ago.
    expect(keys(state)).toEqual(["chat:a", "chat:c", "chat:d"]);
  });

  it("never drops a chat answering in this tab, or the one on view", () => {
    const state = walk(
      [chat("a"), chat("b"), chat("c"), chat("d")],
      context({ maxScreens: 2, busy: ["a"] }),
    );
    expect(keys(state)).toEqual(["chat:a", "chat:d"]);
    expect(visibleScreen(state)?.chatId).toBe("d");
  });

  it("drops hidden screens until their messages fit", () => {
    const state = walk(
      [chat("big"), chat("small"), chat("other")],
      context({ maxHiddenWeight: 500, weights: { big: 1000, small: 30 } }),
    );
    expect(keys(state)).toEqual(["chat:small", "chat:other"]);
  });

  it("drops a chat too heavy to keep on its own, not the light ones", () => {
    const state = walk(
      [chat("a"), chat("b"), chat("big"), chat("c")],
      context({ maxHiddenWeight: 500, weights: { big: 1000 } }),
    );
    expect(keys(state)).toEqual(["chat:a", "chat:b", "chat:c"]);
  });

  it("keeps a heavy chat while it is the one on view", () => {
    const state = walk(
      [chat("a"), chat("big")],
      context({ maxHiddenWeight: 500, weights: { big: 1000 } }),
    );
    expect(keys(state)).toEqual(["chat:a", "chat:big"]);
  });

  it("drops nothing until trimmed", () => {
    const ctx = context({ maxScreens: 2 });
    const shown = [chat("a"), chat("b"), chat("c")].reduce(
      (state, target) => showScreen(state, target, ctx),
      NO_SCREENS,
    );
    expect(keys(shown)).toEqual(["chat:a", "chat:b", "chat:c"]);
    expect(keys(trimScreens(shown, ctx))).toEqual(["chat:b", "chat:c"]);
    const trimmed = trimScreens(shown, ctx);
    expect(trimScreens(trimmed, ctx)).toBe(trimmed);
  });

  it("drops an empty new chat once it is out of view", () => {
    const state = walk([{ newKey: 0 }, chat("a")]);
    expect(keys(state)).toEqual(["chat:a"]);
  });

  it("gives the server render only to the first screen it is asked for", () => {
    const first = showScreen(NO_SCREENS, chat("a"), {
      ...context(),
      server: true,
    });
    const next = showScreen(first, chat("b"), context());
    expect(next.screens.map((screen) => screen.server)).toEqual([true, false]);
  });
});

describe("startScreen", () => {
  it("makes a new chat's screen that chat's screen, under the same key", () => {
    let state = walk([{ newKey: 3 }]);
    state = startScreen(state, "new:3", "abc");
    expect(findScreen(state, chat("abc"))?.key).toBe("new:3");
    // The URL turns into /chat/abc: the same screen stays on view.
    expect(showScreen(state, chat("abc"), context())).toBe(state);
    // Another new chat: the started one is kept, hidden.
    state = showScreen(state, { newKey: 4 }, context());
    expect(keys(state)).toEqual(["new:3", "new:4"]);
  });

  it("ignores an unknown key", () => {
    const state = walk([chat("a")]);
    expect(startScreen(state, "new:9", "x")).toBe(state);
  });
});

describe("dropChat", () => {
  it("removes a deleted chat's hidden screen but not the one on view", () => {
    const state = walk([chat("a"), chat("b")]);
    expect(keys(dropChat(state, "a"))).toEqual(["chat:b"]);
    expect(dropChat(state, "b")).toBe(state);
  });
});
