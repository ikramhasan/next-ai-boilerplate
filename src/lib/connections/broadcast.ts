/*
 * Telling the app's other tabs that a connection changed: the callback page
 * (often a tab the chat opened) posts one message when a connect flow
 * ends; the catalogue page and the chat's Connect card listen and refresh.
 * Client-safe. A message proves nothing (any script on the origin can post
 * one): listeners only re-read the server's state.
 */

export const CONNECTIONS_CHANNEL = "connections";

export interface ConnectionChangedMessage {
  type: "connection-changed";
  /** The toolkit slug. */
  toolkit: string;
  status: "connected" | "failed" | "disconnected";
}

export function isConnectionChangedMessage(
  value: unknown,
): value is ConnectionChangedMessage {
  if (typeof value !== "object" || value === null) {
    return false;
  }
  const message = value as Record<string, unknown>;
  return (
    message.type === "connection-changed" &&
    typeof message.toolkit === "string" &&
    (message.status === "connected" ||
      message.status === "failed" ||
      message.status === "disconnected")
  );
}

/** Post one message to the other tabs; a no-op where BroadcastChannel is missing. */
export function announceConnectionChange(
  message: Omit<ConnectionChangedMessage, "type">,
): void {
  if (typeof BroadcastChannel === "undefined") {
    return;
  }
  const channel = new BroadcastChannel(CONNECTIONS_CHANNEL);
  channel.postMessage({ type: "connection-changed", ...message });
  channel.close();
}

/**
 * Call `onChange` for every connection change another tab announces.
 * Returns the unsubscribe function (for an effect's cleanup).
 */
export function listenForConnectionChanges(
  onChange: (message: ConnectionChangedMessage) => void,
): () => void {
  if (typeof BroadcastChannel === "undefined") {
    return () => undefined;
  }
  const channel = new BroadcastChannel(CONNECTIONS_CHANNEL);
  channel.onmessage = (event: MessageEvent) => {
    if (isConnectionChangedMessage(event.data)) {
      onChange(event.data);
    }
  };
  return () => channel.close();
}
