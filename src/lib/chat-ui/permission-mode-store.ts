import type { ToolPermissionMode } from "@/lib/connections/types";

/*
 * The signed-in user's permission mode on the client (whether the assistant
 * asks before acting), shared by every surface that shows or changes it:
 * the composer's model picker in each chat and the settings page. Created per
 * `ChatAppProvider` mount, never module state, so a server render never
 * shares it between users.
 *
 * - Seeded by the server's render of each page that shows it (the value
 *   saved on the account), like the credit balance.
 * - A change shows at once (optimistic) and is saved through `save`; a
 *   failed save puts the previous mode back and rejects with a
 *   `PermissionModeError`, for a toast. It carries a code, never words of
 *   its own: `offline` (the save never reached the server) or `refused`
 *   with the server's sentence (a server action's error, already in the
 *   requester's language).
 * - Saves run one after another, and `settled()` resolves once none is in
 *   flight: the chat waits for it before sending, because the server reads
 *   the saved mode when a turn starts.
 * - Another tab's confirmed change arrives through `receive` (the provider
 *   relays it over a BroadcastChannel); a page render later re-seeds it.
 */

export interface PermissionModeSnapshot {
  /** Null until a page seeds it. */
  mode: ToolPermissionMode | null;
  /** A save is in flight. */
  saving: boolean;
}

/** The saved mode as one server render sent it (compared by identity). */
export interface PermissionModeSeed {
  mode: ToolPermissionMode;
}

export type SavePermissionMode = (
  mode: ToolPermissionMode,
) => Promise<{ ok: true } | { ok: false; error: string }>;

/** Why a save failed (see above). */
export type PermissionModeFailure =
  | { code: "offline" }
  | { code: "refused"; message: string };

export class PermissionModeError extends Error {
  readonly failure: PermissionModeFailure;

  constructor(failure: PermissionModeFailure) {
    super(failure.code === "refused" ? failure.message : failure.code);
    this.name = "PermissionModeError";
    this.failure = failure;
  }
}

const EMPTY: PermissionModeSnapshot = { mode: null, saving: false };

export class PermissionModeStore {
  private snapshot: PermissionModeSnapshot = EMPTY;
  /** The mode the server has (the last seed or confirmed save). */
  private saved: ToolPermissionMode | null = null;
  private seededFrom: PermissionModeSeed | null = null;
  private queue: Promise<void> = Promise.resolve();
  private inFlight = 0;
  private readonly listeners = new Set<() => void>();

  constructor(
    private readonly options: {
      /** Tell other tabs about a confirmed change. */
      onSaved?: (mode: ToolPermissionMode) => void;
    } = {},
  ) {}

  readonly subscribe = (listener: () => void) => {
    this.listeners.add(listener);
    return () => {
      this.listeners.delete(listener);
    };
  };

  readonly get = (): PermissionModeSnapshot => this.snapshot;

  /**
   * The server's value for one render. Every surface of that render passes
   * the same object, so only a new server render replaces what changed
   * since (a page the router kept from before a change does not). Ignored
   * while a save is in flight: the render may predate it.
   */
  seed(initial: PermissionModeSeed) {
    if (this.inFlight > 0 || initial === this.seededFrom) {
      return;
    }
    this.seededFrom = initial;
    const { mode } = initial;
    this.saved = mode;
    this.set({ mode, saving: false });
  }

  /** Another tab saved a change. */
  receive(mode: ToolPermissionMode) {
    if (this.inFlight > 0) {
      return;
    }
    this.saved = mode;
    this.set({ mode, saving: false });
  }

  /**
   * Show `mode` now and save it. Resolves once saved; rejects with a
   * `PermissionModeError` (its `failure` says why) after putting the
   * previous saved mode back.
   */
  change(mode: ToolPermissionMode, save: SavePermissionMode): Promise<void> {
    this.inFlight += 1;
    this.set({ mode, saving: true });
    const run = this.queue.then(async () => {
      let error: PermissionModeFailure | null = null;
      try {
        const result = await save(mode);
        error = result.ok ? null : { code: "refused", message: result.error };
      } catch {
        error = { code: "offline" };
      }
      this.inFlight -= 1;
      if (error === null) {
        this.saved = mode;
        this.options.onSaved?.(mode);
      }
      const latest = this.inFlight > 0 ? this.snapshot.mode : this.saved;
      this.set({ mode: latest, saving: this.inFlight > 0 });
      if (error !== null) {
        throw new PermissionModeError(error);
      }
    });
    // The queue keeps going after a failure.
    this.queue = run.catch(() => undefined);
    return run;
  }

  /** Resolves once no save is in flight (at once when none is). */
  settled(): Promise<void> {
    return this.inFlight > 0 ? this.queue : Promise.resolve();
  }

  /** A save is in flight: sending must wait for `settled()`. */
  isSaving(): boolean {
    return this.inFlight > 0;
  }

  private set(next: PermissionModeSnapshot) {
    if (
      next.mode === this.snapshot.mode &&
      next.saving === this.snapshot.saving
    ) {
      return;
    }
    this.snapshot = next;
    for (const listener of this.listeners) {
      listener();
    }
  }
}
