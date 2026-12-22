import { sql } from "drizzle-orm";
import {
  bigint,
  boolean,
  check,
  index,
  integer,
  jsonb,
  pgTable,
  primaryKey,
  text,
  uniqueIndex,
  uuid,
} from "drizzle-orm/pg-core";
// Relative, not `@/`: drizzle-kit loads schema files without tsconfig paths.
import {
  CONNECTION_SOURCES,
  type ConnectionSource,
  TOOL_PERMISSION_MODES,
  TOOLKIT_AUTH_KINDS,
  type ToolkitAuthKind,
  type ToolPermissionMode,
} from "../../lib/connections/types";
import { primaryId, timestamps, timestamptz } from "../columns";
import { user } from "./auth";
import { chat, run } from "./chat";

/*
 * Connections: third-party apps a user links through Composio
 * (`src/lib/connections/`).
 *
 * The connected accounts themselves live at Composio, keyed by our
 * `user.id`; nothing here holds a credential. Composio authorises the
 * project, not the user, so every read of an account checks its owner in
 * code (`accounts.ts`).
 */

const inList = (values: readonly string[]) =>
  sql.raw(values.map((value) => `'${value}'`).join(", "));

/**
 * Which backend produced the row (`connectionsSource()`): real Composio or
 * the mock. Both may share a database, so every query filters on it and
 * the mock's rows never stand in for Composio's.
 */
const source = () =>
  text({ enum: CONNECTION_SOURCES })
    .$type<ConnectionSource>()
    .notNull()
    .default("composio");

/**
 * Our copy of Composio's toolkit catalogue, synced daily
 * (`syncCatalogue`), so the catalogue page searches and pages locally
 * instead of calling Composio on every keystroke.
 */
export const connectionToolkit = pgTable(
  "connection_toolkit",
  {
    source: source(),
    slug: text().notNull(),
    name: text().notNull(),
    description: text().notNull(),
    /** Only `https://logos.composio.dev/...`; anything else is dropped. */
    logoUrl: text(),
    categories: jsonb().$type<string[]>().notNull().default([]),
    authKind: text({ enum: TOOLKIT_AUTH_KINDS })
      .$type<ToolkitAuthKind>()
      .notNull(),
    toolsCount: integer().notNull().default(0),
    /** Position in Composio's `sort_by=usage` order (0 = most used). */
    usageRank: integer().notNull(),
    syncedAt: timestamptz().notNull().defaultNow(),
  },
  (table) => [
    primaryKey({
      name: "connection_toolkit_pkey",
      columns: [table.source, table.slug],
    }),
    index("connection_toolkit_source_auth_kind_usage_rank_idx").on(
      table.source,
      table.authKind,
      table.usageRank,
    ),
    check(
      "connection_toolkit_auth_kind_check",
      sql`${table.authKind} in (${inList(TOOLKIT_AUTH_KINDS)})`,
    ),
    check(
      "connection_toolkit_source_check",
      sql`${table.source} in (${inList(CONNECTION_SOURCES)})`,
    ),
  ],
);

/**
 * Composio tool-router sessions. A session fixes the user id and the meta
 * tools it exposes; sessions do not expire, so one per chat (the chat's
 * tool calls) and one per user for the catalogue page (minting connect
 * links) are kept and reused.
 */
export const connectionSession = pgTable(
  "connection_session",
  {
    id: primaryId(),
    userId: uuid()
      .notNull()
      .references(() => user.id, { onDelete: "cascade" }),
    /** Null for the user's account session (the catalogue page). */
    chatId: uuid().references(() => chat.id, { onDelete: "cascade" }),
    /** A mock session id means nothing to Composio, nor the reverse. */
    source: source(),
    composioSessionId: text().notNull(),
    ...timestamps(),
  },
  (table) => [
    // Deleting a user finds their sessions through this.
    index("connection_session_user_id_idx").on(table.userId),
    uniqueIndex("connection_session_chat_id_source_key")
      .on(table.chatId, table.source)
      .where(sql`${table.chatId} is not null`),
    uniqueIndex("connection_session_user_id_source_account_key")
      .on(table.userId, table.source)
      .where(sql`${table.chatId} is null`),
    check(
      "connection_session_source_check",
      sql`${table.source} in (${inList(CONNECTION_SOURCES)})`,
    ),
  ],
);

/**
 * How far each Composio session's usage has been charged
 * (`src/lib/connections/metering.ts`). Written before a chat's first app or
 * sandbox call. Unlike `connection_session` it outlives the chat and the
 * account, so deleting either never leaves used calls uncharged.
 */
export const connectionMeter = pgTable(
  "connection_meter",
  {
    composioSessionId: text().primaryKey(),
    source: source(),
    /** Null once the account was deleted. */
    userId: uuid().references(() => user.id, { onDelete: "set null" }),
    /** The run that used the session last: what is found is charged to it. */
    runId: text().references(() => run.id, { onDelete: "set null" }),
    /** Code ran in the sandbox: it can go on after its call returned. */
    sandboxUsed: boolean().notNull().default(false),
    /** By when the calls started so far have ended, whatever happened. */
    activeUntil: timestamptz().notNull(),
    /** The session's log was read, and charged, up to here. */
    meteredThrough: timestamptz().notNull(),
    /** Set when the log could not be read: the scheduler waits until then. */
    retryAt: timestamptz(),
    /** Sandbox model tokens charged so far, of the session's total. */
    sandboxTokensCharged: bigint({ mode: "number" }).notNull().default(0),
    ...timestamps(),
  },
  (table) => [
    index("connection_meter_user_id_idx").on(table.userId),
    index("connection_meter_run_id_idx").on(table.runId),
    // The scheduler's search for sessions left to read.
    index("connection_meter_source_active_until_idx").on(
      table.source,
      table.activeUntil,
    ),
    check(
      "connection_meter_source_check",
      sql`${table.source} in (${inList(CONNECTION_SOURCES)})`,
    ),
  ],
);

/**
 * Tool metadata from Composio, cached to tell read-only tools (no
 * approval) from writes. Not per user: a tool is the same for everyone.
 * Per source: the mock's classification never decides whether a real
 * write needs approval.
 */
export const connectionTool = pgTable(
  "connection_tool",
  {
    source: source(),
    /** e.g. `GMAIL_SEND_EMAIL`. */
    slug: text().notNull(),
    toolkitSlug: text().notNull(),
    name: text().notNull(),
    /** Composio tags the tool `readOnlyHint`. */
    readOnly: boolean().notNull(),
    fetchedAt: timestamptz().notNull().defaultNow(),
  },
  (table) => [
    primaryKey({
      name: "connection_tool_pkey",
      columns: [table.source, table.slug],
    }),
    check(
      "connection_tool_source_check",
      sql`${table.source} in (${inList(CONNECTION_SOURCES)})`,
    ),
  ],
);

/** Per-user preferences that are not part of the auth profile. */
export const userSetting = pgTable(
  "user_setting",
  {
    userId: uuid()
      .primaryKey()
      .references(() => user.id, { onDelete: "cascade" }),
    /** Whether connection tools' writes ask first (`ask`) or not. */
    toolPermissionMode: text({ enum: TOOL_PERMISSION_MODES })
      .$type<ToolPermissionMode>()
      .notNull()
      .default("ask"),
    /**
     * Saved memories are read into new turns and the memory tools offered
     * (`src/lib/memory/`). A missing row means on.
     */
    memoryEnabled: boolean().notNull().default(true),
    ...timestamps(),
  },
  (table) => [
    check(
      "user_setting_tool_permission_mode_check",
      sql`${table.toolPermissionMode} in (${inList(TOOL_PERMISSION_MODES)})`,
    ),
  ],
);

export type ConnectionToolkitRow = typeof connectionToolkit.$inferSelect;
