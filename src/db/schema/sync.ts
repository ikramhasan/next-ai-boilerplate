import {
  bigint,
  boolean,
  foreignKey,
  index,
  pgTable,
  primaryKey,
  text,
  uuid,
} from "drizzle-orm/pg-core";
// Relative, not `@/`: drizzle-kit loads schema files without tsconfig paths.
import { timestamptz } from "../columns";
import { user } from "./auth";

/*
 * The change feed browsers' local replicas pull from (`src/lib/sync/`,
 * `src/lib/sync/protocol.ts`).
 *
 * - `sync_cursor`: one row per user, `version` the user's latest version.
 *   Every change to a synced row takes the user's next one, at commit
 *   (`sync_touch`, called by deferred constraint triggers on `chat`,
 *   `message`, `message_feedback` and `chat_share`; see the migration
 *   `0025_sync-triggers.sql`). The row lock that bump takes is held to
 *   commit, so one user's versions are handed out in commit order.
 * - `sync_state`: one row per synced entity (only chats so far), stamped
 *   with the version of its latest change. `content_version` moves only
 *   when what the entity's page shows changed. A delete leaves a tombstone
 *   (`deleted`), pruned after a while by the `sync-prune` task, which
 *   raises the user's `floor`: a browser whose cursor is below it missed a
 *   tombstone and starts again.
 *
 * Nothing in the app writes these tables except the triggers and the
 * prune task.
 */

const version = () => bigint({ mode: "number" }).notNull();

export const syncCursor = pgTable(
  "sync_cursor",
  {
    userId: uuid().primaryKey(),
    version: version().default(0),
    /** The highest version of any tombstone pruned for this user. */
    floor: version().default(0),
  },
  (table) => [
    foreignKey({
      name: "sync_cursor_user_id_fkey",
      columns: [table.userId],
      foreignColumns: [user.id],
    }).onDelete("cascade"),
  ],
);

export const syncState = pgTable(
  "sync_state",
  {
    userId: uuid().notNull(),
    /** `chat` for now. */
    entity: text().notNull(),
    entityId: uuid().notNull(),
    version: version(),
    contentVersion: version(),
    deleted: boolean().notNull().default(false),
    updatedAt: timestamptz().notNull().defaultNow(),
  },
  (table) => [
    primaryKey({
      name: "sync_state_pkey",
      columns: [table.userId, table.entity, table.entityId],
    }),
    index("sync_state_user_id_version_idx").on(table.userId, table.version),
    foreignKey({
      name: "sync_state_user_id_fkey",
      columns: [table.userId],
      foreignColumns: [user.id],
    }).onDelete("cascade"),
  ],
);
