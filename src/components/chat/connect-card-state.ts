import type { ChatToolName, ManagedConnection } from "@/lib/ai/tools/schemas";
import type { ConnectionStatus } from "@/lib/connections/types";

/*
 * The Connect card's rows, pure: the status the model saw when it called
 * the tool (stored in the message forever) merged with today's status from
 * `/api/connections/status`, and when to offer "Continue". Client-safe.
 *
 * No words here: the card says each state in the viewer's language
 * (`chat.connect`). The output's `message` is the model's sentence and is
 * never shown; a row's `status` says everything the card words.
 */

export const MANAGE_CONNECTIONS_TOOL =
  "COMPOSIO_MANAGE_CONNECTIONS" satisfies ChatToolName;

/** A row as shown: the stored statuses plus `ready` (nothing to connect). */
export type ConnectRowStatus = ManagedConnection["status"] | "ready";

export interface ConnectRow {
  slug: string;
  name: string;
  logoUrl: string | null;
  status: ConnectRowStatus;
}

/** Today's status per toolkit slug (absent: the server did not say). */
export type LiveStatuses = ReadonlyMap<string, ConnectionStatus>;

/**
 * Rows from the stored output, each with today's status where the server
 * gave one. An app the status route leaves out (one that cannot be
 * connected, an unknown slug) keeps what the tool said.
 */
export function rowsOf(
  connections: readonly ManagedConnection[],
  live: LiveStatuses | null,
): ConnectRow[] {
  return connections.map((connection) => {
    const row: ConnectRow = {
      slug: connection.toolkit,
      name: connection.name,
      logoUrl: connection.logoUrl,
      status: connection.status,
    };
    const today = live?.get(connection.toolkit.toLowerCase());
    if (today === "connected") {
      return { ...row, status: "connected" };
    }
    if (today === "not-connected") {
      return { ...row, status: "needs-connection" };
    }
    if (today === "ready") {
      return { ...row, status: "ready" };
    }
    return row;
  });
}

/**
 * Every app a message's Connect cards hold, once each, in the order they
 * first appeared: what the latest call said about it. "Continue" at the
 * end of the answer is about all of them at once.
 */
export function mergedConnections(
  calls: readonly (readonly ManagedConnection[])[],
): ManagedConnection[] {
  const latest = new Map<string, ManagedConnection>();
  for (const connection of calls.flat()) {
    latest.set(connection.toolkit, connection);
  }
  return [...latest.values()];
}

/**
 * The apps "Continue" says were connected, or null when it is not
 * offered: every app the model asked the user to connect
 * (`needs-connection` when it called the tool) is connected today, and the
 * conversation may continue from this message (the chat's latest answer,
 * finished, nothing running or waiting for an answer).
 */
export function continuedApps(
  connections: readonly ManagedConnection[],
  rows: readonly ConnectRow[],
  canContinue: boolean,
): string[] | null {
  if (!canContinue) {
    return null;
  }
  const asked = connections.filter(
    (connection) => connection.status === "needs-connection",
  );
  if (asked.length === 0) {
    return null;
  }
  const done = asked.every(
    (connection) =>
      rows.find((row) => row.slug === connection.toolkit)?.status ===
      "connected",
  );
  return done ? asked.map((connection) => connection.name) : null;
}

/** What the card's heading is about (`chat.connect.heading`). */
export type HeadingKind =
  | "connect"
  | "failed"
  | "connected"
  | "ready"
  | "unavailable";

/**
 * Nothing left to do or to explain: every app is connected or needs no
 * sign-in. The card is then one short line instead of a row per app.
 */
export function isSettled(rows: readonly ConnectRow[]): boolean {
  return (
    rows.length > 0 &&
    rows.every((row) => row.status === "connected" || row.status === "ready")
  );
}

/**
 * The card's heading, from what the rows show now: its kind and the apps
 * it names (up to two by name, else a count, so a heading stays short), or
 * null for the general "Your connections".
 */
export function headingOf(
  rows: readonly ConnectRow[],
): { kind: HeadingKind; names: string[] | null; count: number } | null {
  const about = (kind: HeadingKind, apps: readonly ConnectRow[]) => ({
    kind,
    names: apps.length > 2 ? null : [...new Set(apps.map((row) => row.name))],
    count: apps.length,
  });
  const waiting = rows.filter((row) => row.status === "needs-connection");
  if (waiting.length > 0) {
    return about("connect", waiting);
  }
  const failed = rows.filter((row) => row.status === "failed");
  if (failed.length > 0) {
    return about("failed", failed);
  }
  if (rows.length === 0) {
    return null;
  }
  if (rows.every((row) => row.status === "connected")) {
    return about("connected", rows);
  }
  if (isSettled(rows)) {
    // Some of them never needed a sign-in: usable, not "connected".
    return about("ready", rows);
  }
  if (rows.every((row) => row.status === "unavailable")) {
    return about("unavailable", rows);
  }
  return null;
}
