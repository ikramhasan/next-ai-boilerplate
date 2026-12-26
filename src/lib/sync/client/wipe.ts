import { forgetAnalyticsUser } from "@/lib/analytics/browser";
import { forgetPastes } from "@/lib/chat-ui/pasted-text";
import { SESSION_FACTS_KEY } from "@/lib/chat-ui/session-facts";
import {
  clearLocalDbIndex,
  deleteLocalDb,
  listLocalDbUserIds,
} from "./local-db";
import {
  ACTIVE_USER_KEY,
  openTabChannel,
  SYNC_CHANNEL,
  type TabChannel,
} from "./tab-channel";

/*
 * Removes everything this app keeps on the device: every user's replica
 * database, the pointer and index keys, unsent composer drafts,
 * replies and long pastes (`chat-draft:*`, src/components/chat/use-draft.ts,
 * use-replies.ts and src/lib/chat-ui/pasted-text.ts), the session facts
 * copy (`session-facts`, src/lib/chat-ui/session-facts.ts) and every Cache
 * Storage cache, and who analytics thinks is here. Then tells other tabs (`wiped`), so they drop their
 * memory too. Each step runs on its own: one failing never skips the rest,
 * and nothing throws.
 */

const DRAFT_PREFIX = "chat-draft:";

export interface WipeDeps {
  factory?: IDBFactory;
  /** `null`: no localStorage. Default: the browser's. */
  storage?: Storage | null;
  /** `null`: no Cache Storage. Default: the browser's. */
  caches?: CacheStorage | null;
  channel?: Pick<TabChannel, "postMessage"> | null;
}

function browserStorage(): Storage | null {
  try {
    return globalThis.localStorage ?? null;
  } catch {
    return null;
  }
}

function browserCaches(): CacheStorage | null {
  try {
    return globalThis.caches ?? null;
  } catch {
    return null;
  }
}

function storageKeys(storage: Storage): string[] {
  const keys: string[] = [];
  for (let index = 0; index < storage.length; index++) {
    const key = storage.key(index);
    if (key !== null) {
      keys.push(key);
    }
  }
  return keys;
}

/** Removes every unsent composer text and reply. */
export function forgetDrafts(storage: Storage | null = browserStorage()) {
  for (const key of storage ? storageKeys(storage) : []) {
    if (key.startsWith(DRAFT_PREFIX)) {
      storage?.removeItem(key);
    }
  }
}

async function step(work: () => unknown) {
  try {
    await work();
  } catch {
    // Independent steps: the next one still runs.
  }
}

export async function wipeLocalData(deps: WipeDeps = {}): Promise<void> {
  const storage = deps.storage === undefined ? browserStorage() : deps.storage;
  const cacheStorage =
    deps.caches === undefined ? browserCaches() : deps.caches;
  let users: string[] = [];
  await step(() => {
    users = listLocalDbUserIds(storage);
    const active = storage?.getItem(ACTIVE_USER_KEY);
    if (active && !users.includes(active)) {
      users.push(active);
    }
  });
  await Promise.all(
    users.map((userId) =>
      step(() => deleteLocalDb(userId, { factory: deps.factory, storage })),
    ),
  );
  await step(() => storage?.removeItem(ACTIVE_USER_KEY));
  await step(() => clearLocalDbIndex(storage));
  await step(() => storage?.removeItem(SESSION_FACTS_KEY));
  await step(() => forgetDrafts(storage));
  await step(forgetPastes);
  await step(async () => {
    if (!cacheStorage) {
      return;
    }
    const names = await cacheStorage.keys();
    await Promise.all(
      names.map((name) => step(() => cacheStorage.delete(name))),
    );
  });
  await step(forgetAnalyticsUser);
  await step(() => deps.channel?.postMessage({ type: "wiped" }));
}

/** `wipeLocalData` with the browser's defaults, telling this app's other tabs. */
export async function wipeDevice(): Promise<void> {
  const channel = openTabChannel(SYNC_CHANNEL);
  await wipeLocalData({ channel });
  channel?.close();
}
