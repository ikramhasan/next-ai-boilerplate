import { compareChats } from "@/lib/chat-ui/chat-list";
import type { SyncChat, SyncMutation } from "@/lib/sync/protocol";
import type { Overlay, ReplicaState } from "./replica";

/*
 * What the list shows from a replica state: the server's rows with this
 * tab's overlays and queued edits on top, sorted like the server's list.
 * Edits are applied the way the server applies them, so confirming one
 * changes nothing on screen.
 */

/** The server's limit on a title (`MAX_TITLE_CHARS` in the chat data). */
const MAX_TITLE_CHARS = 120;

/** A title as the server stores it: whitespace collapsed, capped, or null. */
export function normalizeTitle(title: string): string | null {
  const clean = title.replace(/\s+/g, " ").trim().slice(0, MAX_TITLE_CHARS);
  return clean.length > 0 ? clean : null;
}

/** One queued edit's effect on a row; `null`: the row is gone. */
export function applyMutation(
  row: SyncChat,
  mutation: SyncMutation,
): SyncChat | null {
  switch (mutation.name) {
    case "chat.rename":
      return { ...row, title: normalizeTitle(mutation.args.title) };
    case "chat.pin":
      return { ...row, pinned: mutation.args.pinned };
    case "chat.archive":
      return { ...row, archived: mutation.args.archived };
    case "chat.delete":
      return null;
    case "chat.read":
      return { ...row, unread: false };
    case "chat.branch":
      return row;
    default:
      return row;
  }
}

export function sameRow(a: SyncChat, b: SyncChat): boolean {
  for (const key of Object.keys(a) as (keyof SyncChat)[]) {
    if (a[key] !== b[key]) {
      return false;
    }
  }
  return Object.keys(a).length === Object.keys(b).length;
}

function groupPending(pending: readonly SyncMutation[]) {
  const byChat = new Map<string, SyncMutation[]>();
  for (const mutation of pending) {
    const list = byChat.get(mutation.args.chatId);
    if (list) {
      list.push(mutation);
    } else {
      byChat.set(mutation.args.chatId, [mutation]);
    }
  }
  return byChat;
}

function derive(
  row: SyncChat,
  overlay: Overlay | undefined,
  mutations: readonly SyncMutation[] | undefined,
): SyncChat | null {
  let next: SyncChat | null = overlay ? { ...row, ...overlay.patch } : row;
  for (const mutation of mutations ?? []) {
    if (!next) {
      break;
    }
    next = applyMutation(next, mutation);
  }
  return next;
}

/**
 * The list the UI shows: `locals` and `chats` (the server's row wins),
 * unexpired overlays, then every pending edit in order, sorted like the
 * server's list. Archived chats included. Pass the previous result to keep
 * object identities: an unchanged row is the same object, and an
 * unchanged list is the same array.
 */
export function viewOf(
  state: ReplicaState,
  now: number,
  previous?: readonly SyncChat[],
): readonly SyncChat[] {
  const byChat = groupPending(state.pending);
  const before = new Map<string, SyncChat>();
  for (const row of previous ?? []) {
    before.set(row.id, row);
  }
  const rows: SyncChat[] = [];
  const add = (row: SyncChat) => {
    const overlay = state.overlays.get(row.id);
    const live = overlay && overlay.expiresAt > now ? overlay : undefined;
    const mutations = byChat.get(row.id);
    const next = live || mutations ? derive(row, live, mutations) : row;
    if (!next) {
      return;
    }
    const old = before.get(row.id);
    rows.push(old && old !== next && sameRow(old, next) ? old : next);
  };
  for (const row of state.locals.values()) {
    if (!state.chats.has(row.id)) {
      add(row);
    }
  }
  for (const row of state.chats.values()) {
    add(row);
  }
  rows.sort(compareChats);
  if (
    previous &&
    previous.length === rows.length &&
    rows.every((row, index) => previous[index] === row)
  ) {
    return previous;
  }
  return rows;
}
