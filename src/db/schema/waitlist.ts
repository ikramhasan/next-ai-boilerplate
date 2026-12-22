import { sql } from "drizzle-orm";
import {
  check,
  index,
  pgTable,
  text,
  uniqueIndex,
  uuid,
} from "drizzle-orm/pg-core";
import { primaryId, timestamps, timestamptz } from "../columns";
import { user } from "./auth";

/*
 * The waitlist and its invitations (`src/lib/waitlist/`, AGENTS.md
 * "Waitlist").
 *
 * While an admin has closed sign-ups, visitors leave their address here,
 * and an admin invites them from `/admin/waitlist` (or invites an address
 * directly). An invited address may create an account while sign-ups are
 * closed, by any method; nobody else can. An entry is about an address,
 * not an account: there is no reference to `user`, except the admin who
 * invited it. Deleting the account deletes its entry (`auth.ts`).
 */

export const waitlistEntry = pgTable(
  "waitlist_entry",
  {
    id: primaryId(),
    /** Trimmed and lower-cased (`normalizeWaitlistEmail`). */
    email: text().notNull(),
    /** The language the invitation is written in: the visitor's, at joining. */
    locale: text().notNull(),
    /** Null while waiting. */
    invitedAt: timestamptz(),
    /** The admin who sent the latest invitation (null once they are gone). */
    invitedBy: uuid().references(() => user.id, { onDelete: "set null" }),
    /**
     * SHA-256 of the latest invitation link's token. The link only fills in
     * the sign-up form; the address being invited is what lets it through.
     */
    inviteTokenHash: text(),
    /** The invite code the visitor came with (`src/lib/referrals/`). */
    referralCode: text(),
    ...timestamps(),
  },
  (table) => [
    uniqueIndex("waitlist_entry_email_key").on(table.email),
    uniqueIndex("waitlist_entry_invite_token_hash_key").on(
      table.inviteTokenHash,
    ),
    index("waitlist_entry_created_at_idx").on(table.createdAt),
    index("waitlist_entry_invited_at_idx").on(table.invitedAt),
    // Deleting an admin's account sets their invitations' `invited_by` null.
    index("waitlist_entry_invited_by_idx").on(table.invitedBy),
    check(
      "waitlist_entry_email_check",
      sql`${table.email} = lower(btrim(${table.email})) and length(${table.email}) between 3 and 254`,
    ),
    check(
      "waitlist_entry_invited_check",
      sql`(${table.invitedAt} is null) = (${table.inviteTokenHash} is null)`,
    ),
  ],
);
