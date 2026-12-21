import type { PermissionModeSeed } from "@/lib/chat-ui/permission-mode-store";
import {
  TOOL_PERMISSION_MODES,
  type ToolPermissionMode,
} from "@/lib/connections/types";

/*
 * What the chat screen needs to know about the signed-in session: the
 * user's first name, whether they are an admin (usage figures, and the
 * admin text those need), whether dictation is offered, and the saved
 * permission mode. The app layout's server slot sends them once per hard
 * load (`SessionFactsSlot`); a copy in localStorage (`session-facts`,
 * removed on sign-out by `wipeLocalData`) lets the next load start at once.
 *
 * The copy is a hint, never permission: an admin's hint only makes the
 * screen wait for the server's facts (and the admin text, which only the
 * server sends). Facts for another user drop the copy first.
 */

export const SESSION_FACTS_KEY = "session-facts";

export interface SessionFacts {
  userId: string;
  firstName: string;
  isAdmin: boolean;
  dictation: boolean;
  permissionMode: ToolPermissionMode;
}

interface CachedFacts {
  userId: string;
  firstName: string;
  dictation: boolean;
  permissionMode: ToolPermissionMode;
  adminHint: boolean;
}

/** Admin text (`adminClientMessages`), from the server for admins only. */
export type AdminMessages = Record<string, unknown>;

export type FactsView =
  | { ready: false }
  | {
      ready: true;
      firstName: string;
      isAdmin: boolean;
      dictation: boolean;
      permission: PermissionModeSeed;
      /** Present exactly when `isAdmin`. */
      adminMessages: AdminMessages | null;
    };

export const FACTS_NOT_READY: FactsView = { ready: false };

function isMode(value: unknown): value is ToolPermissionMode {
  return (TOOL_PERMISSION_MODES as readonly unknown[]).includes(value);
}

export function readCachedFacts(storage: Storage | null): CachedFacts | null {
  try {
    const raw = storage?.getItem(SESSION_FACTS_KEY);
    if (!raw) {
      return null;
    }
    const value = JSON.parse(raw) as Partial<CachedFacts> | null;
    if (
      typeof value?.userId === "string" &&
      typeof value.firstName === "string" &&
      typeof value.dictation === "boolean" &&
      typeof value.adminHint === "boolean" &&
      isMode(value.permissionMode)
    ) {
      return {
        userId: value.userId,
        firstName: value.firstName,
        dictation: value.dictation,
        permissionMode: value.permissionMode,
        adminHint: value.adminHint,
      };
    }
  } catch {
    // Unreadable: no copy.
  }
  return null;
}

function writeCachedFacts(storage: Storage | null, facts: SessionFacts) {
  const cached: CachedFacts = {
    userId: facts.userId,
    firstName: facts.firstName,
    dictation: facts.dictation,
    permissionMode: facts.permissionMode,
    adminHint: facts.isAdmin,
  };
  try {
    storage?.setItem(SESSION_FACTS_KEY, JSON.stringify(cached));
  } catch {
    // Full or unavailable: the next load waits for the server.
  }
}

function forgetCachedFacts(storage: Storage | null) {
  try {
    storage?.removeItem(SESSION_FACTS_KEY);
  } catch {
    // Unavailable.
  }
}

/** Created per provider mount; `storage` is null on the server. */
export class SessionFactsStore {
  private cached: CachedFacts | null;
  private server: SessionFacts | null = null;
  private adminMessages: AdminMessages | null = null;
  private seed: PermissionModeSeed | null = null;
  private view: FactsView = FACTS_NOT_READY;
  private readonly listeners = new Set<() => void>();

  constructor(private readonly storage: Storage | null) {
    this.cached = readCachedFacts(storage);
    this.view = this.compute();
  }

  subscribe = (listener: () => void) => {
    this.listeners.add(listener);
    return () => {
      this.listeners.delete(listener);
    };
  };

  getSnapshot = (): FactsView => this.view;

  /** The server's facts for this load. */
  receive(facts: SessionFacts) {
    if (this.cached && this.cached.userId !== facts.userId) {
      forgetCachedFacts(this.storage);
      this.cached = null;
    }
    this.server = facts;
    if (!facts.isAdmin) {
      this.adminMessages = null;
    }
    writeCachedFacts(this.storage, facts);
    this.cached = readCachedFacts(this.storage);
    this.update();
  }

  receiveAdminMessages(messages: AdminMessages) {
    this.adminMessages = messages;
    this.update();
  }

  private permissionSeed(mode: ToolPermissionMode): PermissionModeSeed {
    if (this.seed?.mode !== mode) {
      this.seed = { mode };
    }
    return this.seed;
  }

  private compute(): FactsView {
    const server = this.server;
    if (server) {
      if (server.isAdmin && !this.adminMessages) {
        return FACTS_NOT_READY;
      }
      return {
        ready: true,
        firstName: server.firstName,
        isAdmin: server.isAdmin,
        dictation: server.dictation,
        permission: this.permissionSeed(server.permissionMode),
        adminMessages: server.isAdmin ? this.adminMessages : null,
      };
    }
    const cached = this.cached;
    if (!cached || cached.adminHint) {
      return FACTS_NOT_READY;
    }
    return {
      ready: true,
      firstName: cached.firstName,
      isAdmin: false,
      dictation: cached.dictation,
      permission: this.permissionSeed(cached.permissionMode),
      adminMessages: null,
    };
  }

  private update() {
    const next = this.compute();
    const current = this.view;
    const same =
      next.ready === current.ready &&
      (!next.ready ||
        (current.ready &&
          next.firstName === current.firstName &&
          next.isAdmin === current.isAdmin &&
          next.dictation === current.dictation &&
          next.permission === current.permission &&
          next.adminMessages === current.adminMessages));
    if (same) {
      return;
    }
    this.view = next;
    for (const listener of this.listeners) {
      listener();
    }
  }
}
