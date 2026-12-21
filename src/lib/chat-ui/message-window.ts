/*
 * Which messages of a conversation the message list mounts (`MessageList`
 * in `conversation.tsx`): a window from some message to the end. A chat
 * opens with its last turns; earlier turns are mounted above as the reader
 * scrolls up, or at once when something asks for an earlier message (a
 * search result, the Home key). Rendering a message costs a few
 * milliseconds (its Markdown is parsed then), so mounting all of a long
 * thread made opening it, keeping it hidden and scrolling it cost in
 * proportion to its length.
 *
 * The window always starts at a turn (a user message), and it is kept by
 * the id of its first message, so messages added at the end join it and a
 * newer copy of the chat keeps it where it was, and so does the rest of a
 * conversation that arrives after its end (a hard load sends only the
 * window, `chat-seed.ts`). Pure and framework free:
 * the server and the browser compute the same window from the same
 * messages, so the server's HTML hydrates as it is.
 */

/**
 * Messages a chat opens with (from the start of the turn the count lands
 * in): the most the window opens with. Five turns of short messages fill
 * the screen and some way above it; a chat that still does not fill it
 * takes more at once, before its first paint (`MessageList`).
 */
export const OPEN_WINDOW_MESSAGES = 10;

/**
 * A chat whose last turns are long opens with fewer: three turns of the
 * perf seed's answers are 2,900-4,200 px, several screens at 1280x800 and
 * more on a phone, and a first open then draws 15% sooner at 1x and 25%
 * at 4x than with five (perf/results/fo2-*.md; two turns often leave the
 * screen unfilled, and a second batch is drawn before the first paint:
 * perf/results/fo-w4.md).
 * "Long" is their text: `OPEN_WINDOW_LONG_CHARS` characters are about a
 * screen and a half of plain prose at desktop width, more of anything
 * else. Counted from the messages alone, so the server and the browser
 * agree.
 */
const OPEN_WINDOW_LONG_MESSAGES = 6;
const OPEN_WINDOW_LONG_CHARS = 3000;

/** Where the window starts: its first message, and where that was. */
export interface WindowStart {
  /** Null for a window that starts at the first message, whatever it is. */
  id: string | null;
  index: number;
}

interface Message {
  id: string;
  role: string;
  parts?: readonly { type: string; text?: unknown }[];
}

/** Whether the messages from `from` on hold `limit` characters of text. */
function holdsText(
  messages: readonly Message[],
  from: number,
  limit: number,
): boolean {
  let chars = 0;
  for (let index = Math.max(from, 0); index < messages.length; index++) {
    for (const part of messages[index]?.parts ?? []) {
      if (part.type === "text" && typeof part.text === "string") {
        chars += part.text.length;
      }
    }
    if (chars >= limit) {
      return true;
    }
  }
  return false;
}

/** The start of the turn that holds `index` (0 when there is none before). */
export function turnStartAt(
  messages: readonly Message[],
  index: number,
): number {
  let start = Math.min(Math.max(index, 0), messages.length - 1);
  while (start > 0 && messages[start]?.role !== "user") {
    start -= 1;
  }
  return Math.max(start, 0);
}

/** The window that starts at the turn holding `index`. */
export function windowAt(
  messages: readonly Message[],
  index: number,
): WindowStart {
  const start = turnStartAt(messages, index);
  return start === 0
    ? { id: null, index: 0 }
    : { id: messages[start]?.id ?? null, index: start };
}

/**
 * The window a chat opens with: its last turns (fewer when they are
 * long), or from the turn of the message to show (`focusId`, a search
 * result) when that is earlier.
 */
export function openWindow(
  messages: readonly Message[],
  focusId: string | null,
): WindowStart {
  const long = turnStartAt(
    messages,
    messages.length - OPEN_WINDOW_LONG_MESSAGES,
  );
  let index = holdsText(messages, long, OPEN_WINDOW_LONG_CHARS)
    ? long
    : messages.length - OPEN_WINDOW_MESSAGES;
  if (focusId !== null) {
    const focus = messages.findIndex((message) => message.id === focusId);
    if (focus >= 0 && focus < index) {
      index = focus;
    }
  }
  return windowAt(messages, index);
}

/**
 * The index of the window's first message in `messages` as they are now.
 * When that message is gone (a version switched before it, here or on
 * another device), the window keeps its place: the turn at the same index.
 */
export function windowIndex(
  messages: readonly Message[],
  start: WindowStart,
): number {
  if (start.id === null) {
    return 0;
  }
  const at = start.index;
  // Usually where it was: only messages at the end come and go.
  if (messages[at]?.id === start.id) {
    return at;
  }
  const found = messages.findIndex((message) => message.id === start.id);
  return found >= 0 ? found : turnStartAt(messages, at);
}

/**
 * The window to keep over `messages` when they are only the end of the
 * conversation (`partial`: a hard load's seed, `chat-seed.ts`). A window
 * at their first message is kept by its id, never as "the first message,
 * whatever it is": the earlier messages join above it, and it must stay
 * where it is when they do.
 */
export function heldWindow(
  messages: readonly Message[],
  start: WindowStart,
  partial: boolean,
): WindowStart {
  const first = messages[0];
  return partial && start.id === null && first
    ? { id: first.id, index: 0 }
    : start;
}

/**
 * `next` if it starts before `current` (as `messages` are now), else
 * `current`: the window only ever grows. Updates made from different
 * renders can land in either order (a turn added while scrolling, and
 * everything mounted for Home, in one batch of transitions); applied
 * through this, the later one cannot take back what the other mounted.
 */
export function earlierOf(
  messages: readonly Message[],
  current: WindowStart,
  next: WindowStart,
): WindowStart {
  return windowIndex(messages, next) < windowIndex(messages, current)
    ? next
    : current;
}

/** The window one turn earlier than the one starting at `index`. */
export function earlierWindow(
  messages: readonly Message[],
  index: number,
): WindowStart {
  return windowAt(messages, index - 1);
}
