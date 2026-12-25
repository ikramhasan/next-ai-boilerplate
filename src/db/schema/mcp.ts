import { sql } from "drizzle-orm";
import {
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
import { MAX_MCP_NAME_CHARS } from "../../lib/mcp/limits";
import {
  MCP_AUTH_MODES,
  MCP_PROBLEMS,
  MCP_SERVER_STATUSES,
  MCP_TRANSPORTS,
  type McpAuthMode,
  type McpCatalogue,
  type McpProblem,
  type McpServerStatus,
  type McpTransport,
} from "../../lib/mcp/types";
import { primaryId, timestamps, timestamptz } from "../columns";
import { session, user } from "./auth";
import { chat } from "./chat";

/*
 * MCP servers users added themselves (`src/lib/mcp/`). Every `sealed_*`
 * column is encrypted (`seal.ts`) and never leaves the server; everything a
 * server told us is untrusted text.
 */

const inList = (values: readonly string[]) =>
  sql.raw(values.map((value) => `'${value}'`).join(", "));

export const mcpServer = pgTable(
  "mcp_server",
  {
    id: primaryId(),
    userId: uuid()
      .notNull()
      .references(() => user.id, { onDelete: "cascade" }),
    /** The user's name for it, which the model calls it by too. */
    name: text().notNull(),
    url: text().notNull(),
    enabled: boolean().notNull().default(true),
    /** Shown on the page; the values are sealed. */
    headerNames: jsonb().$type<string[]>().notNull().default([]),
    /** `Record<name, value>`. */
    sealedHeaders: text(),
    authMode: text({ enum: MCP_AUTH_MODES })
      .$type<McpAuthMode>()
      .notNull()
      .default("user"),
    /** The OAuth client the user registered there, if they had to. */
    clientId: text(),
    sealedClientSecret: text(),
    /** `StoredOAuth` (`oauth-store.ts`): our registration and the tokens. */
    sealedOauth: text(),
    signedIn: boolean().notNull().default(false),
    /** Who refreshes the token holds this until then: it works once. */
    refreshingUntil: timestamptz(),
    /** Permissions the server asked for since the last sign-in. */
    wantedScope: text(),
    status: text({ enum: MCP_SERVER_STATUSES })
      .$type<McpServerStatus>()
      .notNull(),
    problem: text({ enum: MCP_PROBLEMS }).$type<McpProblem>(),
    transport: text({ enum: MCP_TRANSPORTS }).$type<McpTransport>(),
    /** What it spoke last: skips finding out again. */
    protocol: jsonb().$type<unknown>(),
    catalogue: jsonb().$type<McpCatalogue>().notNull(),
    toolCount: integer().notNull().default(0),
    /** The lists are read again after this. */
    staleAt: timestamptz().notNull().defaultNow(),
    ...timestamps(),
  },
  (table) => [
    uniqueIndex("mcp_server_user_id_name_key").on(
      table.userId,
      sql`lower(${table.name})`,
    ),
    check(
      "mcp_server_name_length_check",
      sql`char_length(${table.name}) between 1 and ${sql.raw(String(MAX_MCP_NAME_CHARS))}`,
    ),
    check(
      "mcp_server_status_check",
      sql`${table.status} in (${inList(MCP_SERVER_STATUSES)})`,
    ),
    check(
      "mcp_server_auth_mode_check",
      sql`${table.authMode} in (${inList(MCP_AUTH_MODES)})`,
    ),
  ],
);

/** Tools the user lets run without asking, as they were at that moment. */
export const mcpToolRule = pgTable(
  "mcp_tool_rule",
  {
    serverId: uuid()
      .notNull()
      .references(() => mcpServer.id, { onDelete: "cascade" }),
    toolName: text().notNull(),
    /** `McpTool.fingerprint`: a tool that changed since asks again. */
    fingerprint: text().notNull(),
    createdAt: timestamptz().notNull().defaultNow(),
  },
  (table) => [
    primaryKey({
      name: "mcp_tool_rule_pkey",
      columns: [table.serverId, table.toolName],
    }),
  ],
);

/** A sign-in on its way: used once, by the session that started it. */
export const mcpSignIn = pgTable(
  "mcp_sign_in",
  {
    /** SHA-256 of OAuth's `state`. */
    stateHash: text().primaryKey(),
    serverId: uuid()
      .notNull()
      .references(() => mcpServer.id, { onDelete: "cascade" }),
    userId: uuid()
      .notNull()
      .references(() => user.id, { onDelete: "cascade" }),
    sessionId: uuid()
      .notNull()
      .references(() => session.id, { onDelete: "cascade" }),
    /** `PendingSignIn`: the PKCE verifier, the issuer, our client. */
    sealed: text().notNull(),
    expiresAt: timestamptz().notNull(),
  },
  (table) => [
    index("mcp_sign_in_server_id_idx").on(table.serverId),
    index("mcp_sign_in_user_id_idx").on(table.userId),
    index("mcp_sign_in_session_id_idx").on(table.sessionId),
  ],
);

/**
 * A tool call in progress at a server: how far it is, and what it asks the
 * user meanwhile. Deleted when the call ends; an answer is conversation
 * content and is gone once the server has it.
 */
export const mcpCall = pgTable(
  "mcp_call",
  {
    toolCallId: text().primaryKey(),
    userId: uuid()
      .notNull()
      .references(() => user.id, { onDelete: "cascade" }),
    chatId: uuid()
      .notNull()
      .references(() => chat.id, { onDelete: "cascade" }),
    serverId: uuid()
      .notNull()
      .references(() => mcpServer.id, { onDelete: "cascade" }),
    /** 0 to 100, null when the server does not say. */
    percent: integer(),
    /** `ServerRequest[]` still without an answer (`elicitation.ts`). */
    requests: jsonb().$type<unknown[]>().notNull().default([]),
    /** `Record<key, ElicitResult>` given so far. */
    sealedAnswers: text(),
    /** The server's opaque `requestState`, echoed with the answers. */
    sealedState: text(),
    /** The long-running task the server turned the call into. */
    taskId: text(),
    ...timestamps(),
  },
  (table) => [
    index("mcp_call_user_id_idx").on(table.userId),
    index("mcp_call_chat_id_idx").on(table.chatId),
    index("mcp_call_server_id_idx").on(table.serverId),
  ],
);

export type McpServerRow = typeof mcpServer.$inferSelect;
