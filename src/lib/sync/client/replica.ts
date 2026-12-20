import type { PullResponse, SyncChat, SyncMutation } from "@/lib/sync/protocol";
import { sameRow } from "./replica-view";

/*
 * The local replica's state and its transitions. Pure: no I/O, no timers,
 * no globals, so every rule here is tested on its own (`replica.test.ts`
 * drives random interleavings through it). The engine (`sync-engine.ts`)
 * owns one state at a time and replaces it with what these return.
 *
 * - `chats` is the server's truth as last pulled. At cursor c it holds
 *   exactly the live rows whose version is <= c (plus rows seeded from the
 *   server render, which are newer than c).
 * - Everything this tab believes ahead of the server sits on top and never
 *   touches `chats`: `pending` (queued edits, applied in order), `locals`
 *   (chats created here and not listed yet) and `overlays` (short-lived
 *   overrides such as the spinner at send). `viewOf` merges them, so a
 *   pull that races an edit never flickers it back.
 * - A pull is believed only in order: one older than the state is ignored
 *   (it cannot resurrect a chat deleted later), one that starts past the
 *   cursor is a gap, and a full listing after a reset is assembled aside
 *   (`staging`) so the list does not empty out while its pages arrive.
 */

export type OverlayUntil = "running" | "not-running" | "listed";

export type ChatPatch = Partial<Omit<SyncChat, "id">>;

export interface Overlay {
  readonly patch: ChatPatch;
  /** The server row that makes it unnecessary. */
  readonly until: OverlayUntil;
  /** Dropped at this time (ms) whatever the server says. */
  readonly expiresAt: number;
}

export interface ReplicaState {
  readonly chats: ReadonlyMap<string, SyncChat>;
  readonly cursor: number;
  readonly epoch: string | null;
  /**
   * A full listing being assembled after a reset or an epoch change;
   * `chats` stays on screen until its last page arrives.
   */
  readonly staging: ReadonlyMap<string, SyncChat> | null;
  /** Edits not confirmed yet, oldest first. */
  readonly pending: readonly SyncMutation[];
  readonly locals: ReadonlyMap<string, SyncChat>;
  readonly overlays: ReadonlyMap<string, Overlay>;
}

export interface PullSummary {
  /**
   * `applied`: taken in. `stale`: older than the state (or a repeat),
   * ignored. `gap`: starts after the cursor, ignored (pull again from the
   * cursor). `restart`: the epoch changed under an incremental pull; the
   * state now waits for a full listing (pull again from 0).
   */
  outcome: "applied" | "stale" | "gap" | "restart";
  /** Ids whose server row is new or changed. */
  changedIds: string[];
  /** Ids whose server row went away. */
  deletedIds: string[];
  /** Ids whose `contentVersion` rose, or that are new. */
  contentChangedIds: string[];
  /** Ids whose server row went from running to not running. */
  runEndedIds: string[];
  /** The listing was replaced (a reset or an epoch change completed). */
  replaced: boolean;
}

export function createReplica(
  init: {
    chats?: Iterable<SyncChat>;
    cursor?: number;
    epoch?: string | null;
    pending?: readonly SyncMutation[];
  } = {},
): ReplicaState {
  const chats = new Map<string, SyncChat>();
  for (const chat of init.chats ?? []) {
    chats.set(chat.id, chat);
  }
  return {
    chats,
    cursor: init.cursor ?? 0,
    epoch: init.epoch ?? null,
    staging: null,
    pending: init.pending ?? [],
    locals: new Map(),
    overlays: new Map(),
  };
}

function emptySummary(outcome: PullSummary["outcome"]): PullSummary {
  return {
    outcome,
    changedIds: [],
    deletedIds: [],
    contentChangedIds: [],
    runEndedIds: [],
    replaced: false,
  };
}

/** The higher version wins; an equal one keeps the object it has. */
function upsert(target: Map<string, SyncChat>, row: SyncChat) {
  const existing = target.get(row.id);
  if (!existing || existing.version < row.version) {
    target.set(row.id, row);
  }
}

function overlaySatisfied(overlay: Overlay, row: SyncChat | undefined) {
  if (!row) {
    return false;
  }
  if (overlay.until === "listed") {
    return true;
  }
  return overlay.until === "running" ? row.running : !row.running;
}

/** Drop overlays that expired or whose condition the server row meets. */
function pruneOverlays(
  overlays: ReadonlyMap<string, Overlay>,
  chats: ReadonlyMap<string, SyncChat>,
  now: number,
): ReadonlyMap<string, Overlay> {
  let next: Map<string, Overlay> | null = null;
  for (const [id, overlay] of overlays) {
    if (overlay.expiresAt <= now || overlaySatisfied(overlay, chats.get(id))) {
      next ??= new Map(overlays);
      next.delete(id);
    }
  }
  return next ?? overlays;
}

function pruneLocals(
  locals: ReadonlyMap<string, SyncChat>,
  chats: ReadonlyMap<string, SyncChat>,
): ReadonlyMap<string, SyncChat> {
  let next: Map<string, SyncChat> | null = null;
  for (const id of locals.keys()) {
    if (chats.has(id)) {
      next ??= new Map(locals);
      next.delete(id);
    }
  }
  return next ?? locals;
}

function summarize(
  before: ReadonlyMap<string, SyncChat>,
  after: ReadonlyMap<string, SyncChat>,
  ids: Iterable<string>,
  summary: PullSummary,
) {
  for (const id of ids) {
    const old = before.get(id);
    const row = after.get(id);
    if (old === row) {
      continue;
    }
    if (!row) {
      summary.deletedIds.push(id);
      continue;
    }
    summary.changedIds.push(id);
    if (!old || row.contentVersion > old.contentVersion) {
      summary.contentChangedIds.push(id);
    }
    if (old?.running && !row.running) {
      summary.runEndedIds.push(id);
    }
  }
}

function classify(
  state: ReplicaState,
  response: PullResponse,
  since: number,
): PullSummary["outcome"] | "replace" {
  const sameEpoch = state.epoch === response.epoch;
  if (response.reset) {
    return "replace";
  }
  if (!sameEpoch && state.epoch !== null) {
    // A new epoch: only a listing from the start can be believed.
    return since === 0 ? "replace" : "restart";
  }
  if (since > state.cursor) {
    return "gap";
  }
  if (
    response.cursor < state.cursor ||
    (response.cursor === state.cursor && since !== state.cursor)
  ) {
    return "stale";
  }
  return "applied";
}

/** The rows after a pull: on the listing being assembled, or on `chats`. */
function mergeRows(
  state: ReplicaState,
  response: PullResponse,
  fresh: boolean,
): Map<string, SyncChat> {
  const target = new Map<string, SyncChat>(
    fresh ? [] : (state.staging ?? state.chats),
  );
  for (const row of response.chats) {
    // A listing from scratch keeps the objects of rows that did not change,
    // so a reset that changed nothing changes nothing on screen.
    const old = fresh ? state.chats.get(row.id) : undefined;
    upsert(target, old && sameRow(old, row) ? old : row);
  }
  for (const id of response.deleted) {
    target.delete(id);
  }
  return target;
}

/**
 * Takes in a pull (or a push's pull) that was requested from `since`
 * (default: the state's cursor). See `PullSummary` for what is ignored.
 */
export function applyPull(
  state: ReplicaState,
  response: PullResponse,
  now: number,
  since = state.cursor,
): { state: ReplicaState; summary: PullSummary } {
  const kind = classify(state, response, since);
  if (kind === "stale" || kind === "gap") {
    return { state, summary: emptySummary(kind) };
  }
  if (kind === "restart") {
    return {
      state: { ...state, staging: new Map(), cursor: 0, epoch: response.epoch },
      summary: emptySummary("restart"),
    };
  }
  // A replacement while nothing is listed needs no staging: show the pages
  // as they come (a first load).
  const fresh = kind === "replace";
  const stage = fresh ? state.chats.size > 0 : state.staging !== null;
  const target = mergeRows(state, response, fresh);
  const summary = emptySummary("applied");
  let chats: ReadonlyMap<string, SyncChat> = state.chats;
  let staging: ReadonlyMap<string, SyncChat> | null = null;
  if (stage && response.more) {
    staging = target;
  } else {
    chats = target;
    summary.replaced = stage || fresh;
    // A finished listing may drop any row; an increment only its own.
    const touched = stage
      ? new Set([...state.chats.keys(), ...chats.keys()])
      : [...response.chats.map((row) => row.id), ...response.deleted];
    summarize(state.chats, chats, touched, summary);
  }
  return {
    state: {
      ...state,
      chats,
      staging,
      cursor: response.cursor,
      epoch: response.epoch,
      locals: pruneLocals(state.locals, chats),
      overlays: pruneOverlays(state.overlays, chats, now),
    },
    summary,
  };
}

/**
 * Rows from the server render, ahead of the first pull. At cursor c the
 * state holds exactly the live rows with version <= c, so a row it lacks
 * is new only when its version is above c; otherwise it was deleted (or
 * is not ours) and a stale render must not bring it back. A row it has is
 * replaced only by a higher version. The cursor does not move.
 */
export function applySeed(
  state: ReplicaState,
  rows: readonly SyncChat[],
  now: number,
): ReplicaState {
  let chats: Map<string, SyncChat> | null = null;
  for (const row of rows) {
    const existing = state.chats.get(row.id);
    const accept = existing
      ? existing.version < row.version
      : row.version > state.cursor;
    if (accept) {
      chats ??= new Map(state.chats);
      chats.set(row.id, row);
    }
  }
  if (!chats) {
    return state;
  }
  return {
    ...state,
    chats,
    locals: pruneLocals(state.locals, chats),
    overlays: pruneOverlays(state.overlays, chats, now),
  };
}

export function addPending(
  state: ReplicaState,
  mutation: SyncMutation,
): ReplicaState {
  return { ...state, pending: [...state.pending, mutation] };
}

/** Removes the given mutations from `pending` (confirmed or refused). */
export function settlePending(
  state: ReplicaState,
  ids: ReadonlySet<string>,
): ReplicaState {
  if (ids.size === 0) {
    return state;
  }
  const pending = state.pending.filter((mutation) => !ids.has(mutation.id));
  return pending.length === state.pending.length
    ? state
    : { ...state, pending };
}

/** Replaces `pending` (reloaded from the shared outbox). */
export function setPending(
  state: ReplicaState,
  pending: readonly SyncMutation[],
): ReplicaState {
  const same =
    pending.length === state.pending.length &&
    pending.every(
      (mutation, index) => state.pending[index]?.id === mutation.id,
    );
  return same ? state : { ...state, pending };
}

export function addLocal(state: ReplicaState, chat: SyncChat): ReplicaState {
  if (state.chats.has(chat.id)) {
    return state;
  }
  const locals = new Map(state.locals);
  locals.set(chat.id, chat);
  return { ...state, locals };
}

export function removeLocal(state: ReplicaState, id: string): ReplicaState {
  if (!state.locals.has(id)) {
    return state;
  }
  const locals = new Map(state.locals);
  locals.delete(id);
  return { ...state, locals };
}

/** Sets (merging into an unexpired one) an overlay on a chat. */
export function setOverlay(
  state: ReplicaState,
  id: string,
  patch: ChatPatch,
  until: OverlayUntil,
  expiresAt: number,
  now: number,
): ReplicaState {
  const current = state.overlays.get(id);
  const merged =
    current && current.expiresAt > now ? { ...current.patch, ...patch } : patch;
  const overlays = new Map(state.overlays);
  overlays.set(id, { patch: merged, until, expiresAt });
  return { ...state, overlays };
}

/** Drops expired overlays (so the view stops paying for them). */
export function expireOverlays(state: ReplicaState, now: number): ReplicaState {
  let overlays: Map<string, Overlay> | null = null;
  for (const [id, overlay] of state.overlays) {
    if (overlay.expiresAt <= now) {
      overlays ??= new Map(state.overlays);
      overlays.delete(id);
    }
  }
  return overlays ? { ...state, overlays } : state;
}

/** The earliest time an overlay expires, if any (for a timer). */
export function nextOverlayExpiry(state: ReplicaState): number | null {
  let next: number | null = null;
  for (const overlay of state.overlays.values()) {
    if (next === null || overlay.expiresAt < next) {
      next = overlay.expiresAt;
    }
  }
  return next;
}
