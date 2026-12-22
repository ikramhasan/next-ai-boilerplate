import { sql } from "drizzle-orm";
import { check, index, pgTable, text, uuid } from "drizzle-orm/pg-core";
// Relative, not `@/`: drizzle-kit loads schema files without tsconfig paths.
import { primaryId, timestamptz } from "../columns";
import { user } from "./auth";

/*
 * Referrals (`src/lib/referrals/`, AGENTS.md "Referrals"): who invited
 * whom.
 */

/** A user's invite code: one each, made when first asked for, never changed. */
export const referralCode = pgTable(
  "referral_code",
  {
    userId: uuid()
      .primaryKey()
      .references(() => user.id, { onDelete: "cascade" }),
    /** As `normalizeReferralCode` returns it. */
    code: text().notNull().unique("referral_code_code_key"),
    createdAt: timestamptz().notNull().defaultNow(),
  },
  (table) => [
    check("referral_code_code_check", sql`${table.code} ~ '^[2-9A-Z]{8}$'`),
  ],
);

/**
 * An account created through someone's code: at most one per account,
 * written when it is created and never moved to another inviter. Either
 * side can delete their account; the other's history keeps the row.
 */
export const referral = pgTable(
  "referral",
  {
    id: primaryId(),
    /** Who invited; null once their account is gone. */
    referrerId: uuid().references(() => user.id, { onDelete: "set null" }),
    /** Who joined; null once their account is gone. */
    inviteeId: uuid()
      .unique("referral_invitee_id_key")
      .references(() => user.id, { onDelete: "set null" }),
    createdAt: timestamptz().notNull().defaultNow(),
  },
  (table) => [
    index("referral_referrer_id_created_at_idx").on(
      table.referrerId,
      table.createdAt,
    ),
    check(
      "referral_not_self_check",
      sql`${table.referrerId} <> ${table.inviteeId}`,
    ),
  ],
);
