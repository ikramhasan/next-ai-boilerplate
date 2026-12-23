import type { ChatBody } from "@/lib/sync/protocol";
import { openWindow, windowIndex } from "./message-window";

/*
 * What a hard load of `/chat/<id>` hands the browser: the conversation's
 * end, cut to the message window the list opens with (`message-window.ts`),
 * not the whole chat. The page's HTML then weighs the same for a chat of
 * 30 messages and one of 3,000; the rest reaches the screen afterwards
 * (`OpenChat` in `chat-area.tsx`).
 *
 * A seed is not a `ChatBody` and cannot be passed for one: it has no
 * `messages`. The replica keeps whole bodies only (`putBody`); a seed kept
 * there would later be served as the whole conversation, offline included.
 * Only a seed that holds everything (`before === 0`) becomes a body
 * (`wholeOfSeed`). Client-safe and pure.
 */
export interface ChatBodySeed {
  chat: ChatBody["chat"];
  /** The end of the selected branch, from the window's first message. */
  tail: ChatBody["messages"];
  /** How many messages of the branch come before `tail` (0: it is all). */
  before: number;
  activeRunId: string | null;
  /** Only the entries of messages in `tail`. */
  branches: ChatBody["branches"];
  /** Only the entries of messages in `tail`. */
  feedback: ChatBody["feedback"];
  branchedFrom: ChatBody["branchedFrom"];
}

function pick<T>(
  record: Readonly<Record<string, T>>,
  ids: ReadonlySet<string>,
): Record<string, T> {
  const kept: Record<string, T> = {};
  for (const [id, value] of Object.entries(record)) {
    if (ids.has(id)) {
      kept[id] = value;
    }
  }
  return kept;
}

/**
 * Below this many bytes (as JSON) the messages before the window are sent
 * too. A short chat then opens whole, as before: a window of short
 * messages that does not fill the screen takes earlier turns before its
 * first paint (`MessageList`), and if those came later the window would
 * move down as they joined above it.
 */
const SEED_WHOLE_BELOW_BYTES = 64 * 1024;

/** Whether the messages before `start` weigh less than `limit` (as JSON). */
function lightBefore(
  messages: ChatBody["messages"],
  start: number,
  limit: number,
): boolean {
  let bytes = 0;
  for (let index = start - 1; index >= 0; index--) {
    bytes += JSON.stringify(messages[index]).length;
    if (bytes >= limit) {
      return false;
    }
  }
  return true;
}

/**
 * The body cut to the window the list opens with: its last turns, or from
 * the turn of `focusId` (`?m=`) when that is earlier. Whole when what
 * comes before is light (`SEED_WHOLE_BELOW_BYTES`).
 */
export function seedOf(
  body: ChatBody,
  focusId: string | null,
  wholeBelowBytes = SEED_WHOLE_BELOW_BYTES,
): ChatBodySeed {
  const opened = windowIndex(body.messages, openWindow(body.messages, focusId));
  const start = lightBefore(body.messages, opened, wholeBelowBytes)
    ? 0
    : opened;
  const tail = start === 0 ? body.messages : body.messages.slice(start);
  const ids = new Set(tail.map((message) => message.id));
  return {
    chat: body.chat,
    tail,
    before: start,
    activeRunId: body.activeRunId,
    branches: start === 0 ? body.branches : pick(body.branches, ids),
    feedback: start === 0 ? body.feedback : pick(body.feedback, ids),
    branchedFrom: body.branchedFrom,
  };
}

/** The seed as a body, when it holds the whole conversation. */
export function wholeOfSeed(seed: ChatBodySeed): ChatBody | null {
  if (seed.before > 0) {
    return null;
  }
  return {
    chat: seed.chat,
    messages: seed.tail,
    activeRunId: seed.activeRunId,
    branches: seed.branches,
    feedback: seed.feedback,
    branchedFrom: seed.branchedFrom,
  };
}
