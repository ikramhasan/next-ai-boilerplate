import { sql } from "drizzle-orm";
import {
  bigint,
  check,
  index,
  pgTable,
  text,
  uniqueIndex,
  uuid,
} from "drizzle-orm/pg-core";
// Relative, not `@/`: drizzle-kit loads schema files without tsconfig paths.
import { primaryId, timestamptz } from "../columns";
import { user } from "./auth";

/*
 * Credits (`src/lib/credits/`, AGENTS.md "Credits").
 *
 * A user's balance is recomputed, never stored: the sum of `credit_grant`
 * (credits in) minus the sum of `model_call.credit_micros` (credits used).
 * Amounts are integer micro-credits (1 credit = 1,000,000).
 */

const CREDIT_GRANT_KINDS = ["signup", "admin"] as const;

/**
 * Credits given to a user. Append-only: no code updates or deletes a row
 * (a correction is another row, negative if need be).
 *
 * - `signup`: issued once per account, lazily on the first balance read
 *   (the partial unique index makes concurrent reads issue one).
 * - `admin`: an admin's adjustment, signed.
 */
export const creditGrant = pgTable(
  "credit_grant",
  {
    id: primaryId(),
    userId: uuid()
      .notNull()
      .references(() => user.id, { onDelete: "cascade" }),
    kind: text({ enum: CREDIT_GRANT_KINDS }).notNull(),
    /** Signed micro-credits; a `signup` grant is never negative. */
    amountMicros: bigint({ mode: "number" }).notNull(),
    /** Shown to admins only. */
    note: text(),
    /** The admin who granted it; null for the sign-up grant. */
    createdBy: uuid().references(() => user.id, { onDelete: "set null" }),
    createdAt: timestamptz().notNull().defaultNow(),
  },
  (table) => [
    // A user's credits granted: index-only.
    index("credit_grant_user_id_amount_idx").on(
      table.userId,
      table.amountMicros,
    ),
    index("credit_grant_created_by_idx").on(table.createdBy),
    uniqueIndex("credit_grant_user_id_signup_key")
      .on(table.userId)
      .where(sql`${table.kind} = 'signup'`),
    check("credit_grant_kind_check", sql`${table.kind} in ('signup', 'admin')`),
    check(
      "credit_grant_signup_amount_check",
      sql`${table.kind} <> 'signup' or ${table.amountMicros} >= 0`,
    ),
  ],
);

/**
 * Which emails have had sign-up credits, so deleting an account (or adding
 * `+tag` to the address) and signing up again does not earn them twice.
 * The key is an HMAC-SHA256 of the normalised email under the auth secret
 * (`src/lib/credits/signup-claim.ts`); the address itself is never stored.
 * Deliberately no reference to `user`: a claim outlives the account.
 * Written once per email by `issueSignupGrant`; never updated or deleted.
 */
export const signupCreditClaim = pgTable("signup_credit_claim", {
  /** Hex HMAC-SHA256 of the normalised email. */
  emailHash: text().primaryKey(),
  claimedAt: timestamptz().notNull().defaultNow(),
});
