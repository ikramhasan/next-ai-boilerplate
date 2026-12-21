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
import { primaryId, timestamps, timestamptz } from "../columns";
import { session, user } from "./auth";

/*
 * A change of a user's email address in progress (`src/lib/auth/email-change.ts`).
 * At most one per user. It belongs to the session that started it, and that
 * session alone can finish it: signing out (or any revocation) cancels it.
 *
 * Stage `current`: a code went to the address the account has now. Stage
 * `new`: that code was right, and a code went to the new address (or, when
 * that address already has an account, a notice and no code: `codeHash` is
 * null and nothing can match). The account's email changes only when the
 * second code is right.
 *
 * A pending row reserves nothing: whether the new address is free is
 * checked again in the transaction that changes it.
 */
export const emailChange = pgTable(
  "email_change",
  {
    id: primaryId(),
    userId: uuid()
      .notNull()
      .references(() => user.id, { onDelete: "cascade" }),
    sessionId: uuid()
      .notNull()
      .references(() => session.id, { onDelete: "cascade" }),
    /** The account's address when the change started; it must still be. */
    currentEmail: text().notNull(),
    /** Trimmed and lower-cased, like Better Auth's. */
    newEmail: text().notNull(),
    stage: text({ enum: ["current", "new"] }).notNull(),
    /** HMAC of the code, bound to this row and stage; null: no code sent. */
    codeHash: text(),
    /** Wrong codes entered for the code now in force. */
    attempts: integer().notNull().default(0),
    /** Codes sent at this stage (the first one and resends). */
    sends: integer().notNull().default(1),
    /** When the code now in force stops working. */
    expiresAt: timestamptz().notNull(),
    ...timestamps(),
  },
  (table) => [
    uniqueIndex("email_change_user_id_key").on(table.userId),
    index("email_change_session_id_idx").on(table.sessionId),
    check(
      "email_change_stage_check",
      sql`${table.stage} in ('current', 'new')`,
    ),
  ],
);
