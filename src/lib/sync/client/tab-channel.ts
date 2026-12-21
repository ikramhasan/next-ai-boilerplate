/*
 * What tabs of this app tell each other over the `sync` BroadcastChannel.
 * A message is a nudge, never data: each tab reads the truth itself (the
 * server, or the shared database).
 *
 * - `poke`: the leader's events stream said something changed: pull.
 * - `outbox`: the shared outbox changed (an edit queued or sent): reload it.
 * - `wiped`: local data was wiped (sign-out, a 401): drop memory too.
 */

export const SYNC_CHANNEL = "sync";

/** localStorage: the user whose database a fresh tab opens first. */
export const ACTIVE_USER_KEY = "replica-user";

export type TabMessage =
  | { type: "poke" }
  | { type: "outbox" }
  | { type: "wiped" };

/** The part of BroadcastChannel the engine uses (injectable in tests). */
export interface TabChannel {
  postMessage(message: TabMessage): void;
  /** Starts delivering messages; returns a function that stops it. */
  listen(handler: (message: TabMessage) => void): () => void;
  close(): void;
}

function isTabMessage(value: unknown): value is TabMessage {
  if (typeof value !== "object" || value === null || !("type" in value)) {
    return false;
  }
  const { type } = value;
  return type === "poke" || type === "outbox" || type === "wiped";
}

/** The browser's BroadcastChannel, or undefined where there is none. */
export function openTabChannel(name = SYNC_CHANNEL): TabChannel | undefined {
  if (typeof BroadcastChannel === "undefined") {
    return undefined;
  }
  const channel = new BroadcastChannel(name);
  return {
    postMessage(message) {
      try {
        channel.postMessage(message);
      } catch {
        // Closed: nobody to tell.
      }
    },
    listen(handler) {
      const onMessage = (event: MessageEvent<unknown>) => {
        if (isTabMessage(event.data)) {
          handler(event.data);
        }
      };
      channel.addEventListener("message", onMessage);
      return () => channel.removeEventListener("message", onMessage);
    },
    close() {
      channel.close();
    },
  };
}
