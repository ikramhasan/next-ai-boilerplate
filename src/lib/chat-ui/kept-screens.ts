/*
 * Which chat screens the chat area keeps mounted (`ChatArea`). The screen
 * on view is one of them; the others stay mounted but hidden (React's
 * `<Activity mode="hidden">`), so coming back to a recent chat is a
 * visibility flip instead of a new render, with its scroll position, its
 * draft and its live answer as they were. Pure and framework free.
 *
 * - A screen shows an opened chat (`chatId`) or a new chat (`newKey`, the
 *   app's `newChatKey` when it opened). A new chat's screen gets its chat
 *   id with its first message and keeps its React key: it is that chat's
 *   screen from then on.
 * - The page's server render is used at most once, by the first screen,
 *   and only when the caller says so (`server`).
 * - Bounded (`trimScreens`, which the area runs once the browser is idle
 *   after a switch, so unmounting a big chat never delays the next one's
 *   paint): at most `maxScreens`, and the hidden ones together at most
 *   `maxHiddenWeight` (mounted messages: a screen mounts its message window,
 *   `message-window.ts`): a hidden screen's DOM still costs memory
 *   and style work (`:has()` rules match inside `display: none`). A screen
 *   heavier than that on its own goes first; then the least recently
 *   shown. The one on view and one answering in this tab never go. A new
 *   chat's screen with nothing in it goes too (its draft is stored; a new
 *   one costs nothing).
 * - Screens keep the order they were created in: moving a mounted element
 *   would lose its scroll position.
 */

export interface KeptScreen {
  /** React key, fixed for the screen's life. */
  key: string;
  /** The chat it shows; null for a new chat before its first message. */
  chatId: string | null;
  /** A new chat's screen: the `newChatKey` it opened with. */
  newKey: number | null;
  /** Renders the page's server render. */
  server: boolean;
  /** When it was last shown (higher is more recent). */
  shown: number;
}

export interface KeptScreens {
  screens: readonly KeptScreen[];
  clock: number;
}

export type ScreenTarget = { chatId: string } | { newKey: number };

export interface KeepLimits {
  maxScreens: number;
  maxHiddenWeight: number;
}

export interface KeepContext {
  limits: KeepLimits;
  /** An answer is being written in this tab (never dropped). */
  busy(chatId: string): boolean;
  /** What a hidden screen of this chat costs to keep (its mounted messages). */
  weight(chatId: string): number;
}

export const NO_SCREENS: KeptScreens = { screens: [], clock: 0 };

function matches(screen: KeptScreen, target: ScreenTarget): boolean {
  return "chatId" in target
    ? screen.chatId === target.chatId
    : screen.newKey === target.newKey;
}

export function findScreen(
  state: KeptScreens,
  target: ScreenTarget,
): KeptScreen | undefined {
  return state.screens.find((screen) => matches(screen, target));
}

/** The screen on view: the one shown last. */
export function visibleScreen(state: KeptScreens): KeptScreen | undefined {
  let latest: KeptScreen | undefined;
  for (const screen of state.screens) {
    if (!latest || screen.shown > latest.shown) {
      latest = screen;
    }
  }
  return latest;
}

/** What a hidden screen costs to keep (a new chat's: nothing). */
function weightOf(screen: KeptScreen, context: KeepContext): number {
  return screen.chatId === null ? 0 : context.weight(screen.chatId);
}

/**
 * The next screen to drop: one too heavy to keep on its own first, else
 * the least recently shown. Never the one on view or one answering.
 */
function nextVictim(
  screens: readonly KeptScreen[],
  visibleKey: string,
  context: KeepContext,
): KeptScreen | undefined {
  const droppable = screens.filter(
    (screen) =>
      screen.key !== visibleKey &&
      !(screen.chatId !== null && context.busy(screen.chatId)),
  );
  const tooHeavy = droppable.filter(
    (screen) => weightOf(screen, context) > context.limits.maxHiddenWeight,
  );
  const candidates = tooHeavy.length > 0 ? tooHeavy : droppable;
  return candidates.reduce<KeptScreen | undefined>(
    (oldest, screen) =>
      !oldest || screen.shown < oldest.shown ? screen : oldest,
    undefined,
  );
}

function evict(
  screens: readonly KeptScreen[],
  visibleKey: string,
  context: KeepContext,
): readonly KeptScreen[] {
  // An empty new chat out of view costs a mount to bring back, nothing more.
  let kept = screens.filter(
    (screen) => screen.key === visibleKey || screen.chatId !== null,
  );
  const hiddenWeight = () =>
    kept.reduce(
      (sum, screen) =>
        screen.key === visibleKey ? sum : sum + weightOf(screen, context),
      0,
    );
  while (
    kept.length > context.limits.maxScreens ||
    hiddenWeight() > context.limits.maxHiddenWeight
  ) {
    const victim = nextVictim(kept, visibleKey, context);
    if (!victim) {
      break;
    }
    kept = kept.filter((screen) => screen !== victim);
  }
  return kept.length === screens.length ? screens : kept;
}

/**
 * Shows the target's screen (kept or new); drops nothing (`trimScreens`).
 * Returns `state` itself when the target is already the one on view.
 */
export function showScreen(
  state: KeptScreens,
  target: ScreenTarget,
  context: { server: boolean },
): KeptScreens {
  const found = findScreen(state, target);
  if (found && found.shown === state.clock) {
    return state;
  }
  const clock = state.clock + 1;
  let screens: readonly KeptScreen[];
  let shown: KeptScreen;
  if (found) {
    shown = { ...found, shown: clock };
    screens = state.screens.map((screen) =>
      screen === found ? shown : screen,
    );
  } else {
    shown =
      "chatId" in target
        ? {
            key: `chat:${target.chatId}`,
            chatId: target.chatId,
            newKey: null,
            server: context.server,
            shown: clock,
          }
        : {
            key: `new:${target.newKey}`,
            chatId: null,
            newKey: target.newKey,
            server: context.server,
            shown: clock,
          };
    screens = [...state.screens, shown];
  }
  return { screens, clock };
}

/** Drops what no longer fits; `state` itself when everything does. */
export function trimScreens(
  state: KeptScreens,
  context: KeepContext,
): KeptScreens {
  const visible = visibleScreen(state);
  if (!visible) {
    return state;
  }
  const screens = evict(state.screens, visible.key, context);
  return screens === state.screens ? state : { ...state, screens };
}

/** A new chat's screen got its chat's id (its first message was sent). */
export function startScreen(
  state: KeptScreens,
  key: string,
  chatId: string,
): KeptScreens {
  const screen = state.screens.find((item) => item.key === key);
  if (!screen || screen.chatId === chatId) {
    return state;
  }
  return {
    ...state,
    screens: state.screens.map((item) =>
      item === screen ? { ...item, chatId } : item,
    ),
  };
}

/** A chat was deleted: its hidden screen goes (the one on view stays). */
export function dropChat(state: KeptScreens, chatId: string): KeptScreens {
  const visible = visibleScreen(state);
  const screens = state.screens.filter(
    (screen) => screen.chatId !== chatId || screen === visible,
  );
  return screens.length === state.screens.length
    ? state
    : { ...state, screens };
}
