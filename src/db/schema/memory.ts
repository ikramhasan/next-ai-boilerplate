import { sql } from "drizzle-orm";
import {
  check,
  index,
  integer,
  pgTable,
  text,
  uniqueIndex,
  uuid,
} from "drizzle-orm/pg-core";
// Relative, not `@/`: drizzle-kit loads schema files without tsconfig paths.
import { MAX_MEMORY_ENTRY_CHARS } from "../../lib/memory/limits";
import { primaryId, timestamps } from "../columns";
import { user } from "./auth";
import { chat } from "./chat";

/*
 * Saved memories (`src/lib/memory/`): facts and preferences about a user
 * that carry across their chats. One row per entry, never one growing text.
 *
 * The model reads them only as a snapshot the server attaches to a user
 * message (`data-memory`, stored and replayed with the history) and writes
 * them only through the `saveMemory` and `deleteMemory` tools. Memory is
 * conversation content: nothing in `src/lib/admin/` reads this table.
 */

export const memory = pgTable(
  "memory",
  {
    id: primaryId(),
    userId: uuid()
      .notNull()
      .references(() => user.id, { onDelete: "cascade" }),
    /**
     * The short id the model and the UI use (`[k3f9a2]` in the snapshot):
     * six characters of `[a-z0-9]`, unique per user.
     */
    ref: text().notNull(),
    /** One line (`normalizeMemoryContent`), 1..`MAX_MEMORY_ENTRY_CHARS`. */
    content: text().notNull(),
    /** `estimateMemoryTokens(content)`, so the budget is a SQL sum. */
    tokenEstimate: integer().notNull(),
    /** The chat the entry was saved from; null once it is deleted. */
    sourceChatId: uuid().references(() => chat.id, { onDelete: "set null" }),
    ...timestamps(),
  },
  (table) => [
    uniqueIndex("memory_user_id_ref_key").on(table.userId, table.ref),
    // A user's entries in snapshot order.
    index("memory_user_id_created_at_ref_idx").on(
      table.userId,
      table.createdAt,
      table.ref,
    ),
    // Deleting a chat sets its entries' source to null through this.
    index("memory_source_chat_id_idx").on(table.sourceChatId),
    check(
      "memory_content_length_check",
      sql`char_length(${table.content}) between 1 and ${sql.raw(String(MAX_MEMORY_ENTRY_CHARS))}`,
    ),
    check("memory_ref_format_check", sql`${table.ref} ~ '^[a-z0-9]{6}$'`),
    check("memory_token_estimate_check", sql`${table.tokenEstimate} >= 0`),
  ],
);
