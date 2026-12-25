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
import { billingAllowance, creditPackOrder } from "./billing";
import { gift, giftCode } from "./gift";
import { referral } from "./referral";

/*
 * Credits (`src/lib/credits/`, AGENTS.md "Credits").
 *
 * A user's balance is recomputed, never stored: the sum of `credit_grant`
 * (credits in) minus the sum of `model_call.credit_micros` (credits used).
 * Amounts are integer micro-credits (1 credit = 1,000,000).
 */

const CREDIT_GRANT_KINDS = [
  "signup",
  "admin",
  "subscription",
  "subscription_topup",
  "subscription_expiry",
  "credit_pack",
  "credit_pack_refund",
  "referral",
  "referral_refund",
  "gift",
] as const;
export type CreditGrantKind = (typeof CREDIT_GRANT_KINDS)[number];

/**
 * Credits given to a user. Append-only: no code updates or deletes a row
 * (a correction is another row, negative if need be).
 *
 * - `signup`: issued once per account, lazily on the first balance read
 *   (the partial unique index makes concurrent reads issue one).
 * - `admin`: an admin's adjustment, signed.
 * - `subscription`: a paid plan's credits for one month
 *   (`billing_allowance`), once per month: the partial unique index
 *   refuses a second.
 * - `subscription_topup`: more of that month's credits after an upgrade.
 * - `subscription_expiry`: what was left of that month's credits when it
 *   ended, taken back (negative), once per month. Written only by
 *   `src/lib/billing/allowance.ts`, like the two above.
 * - `credit_pack`: a credit pack a subscriber bought (`credit_pack_order`),
 *   once per order (the partial unique index). Never expires.
 * - `credit_pack_refund`: what a refund of that order took back
 *   (negative); the rows of one order never add up to more than its
 *   grant. Both written only by `src/lib/billing/packs-store.ts`.
 * - `referral`: credits for an invited person's first subscription, one per
 *   side of a `referral`. Never expires.
 * - `referral_refund`: what was left of it, taken back (negative) when that
 *   payment was. Both written only by `src/lib/referrals/rewards.ts`.
 * - `gift`: a gift code the user redeemed, once per gift (the partial unique
 *   index). Never expires. Written only by `src/lib/gifts/store.ts`.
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
    /** The admin who granted it; null for every other kind. */
    createdBy: uuid().references(() => user.id, { onDelete: "set null" }),
    /** The month of a paid plan the row belongs to; null for other kinds. */
    allowanceId: uuid().references(() => billingAllowance.id, {
      onDelete: "cascade",
    }),
    /** The credit pack order the row belongs to; null for other kinds. */
    packOrderId: uuid().references(() => creditPackOrder.id, {
      onDelete: "cascade",
    }),
    /** The referral the row belongs to; null for other kinds. */
    referralId: uuid().references(() => referral.id, { onDelete: "cascade" }),
    /** The gift and the code of it the row came from; null for other kinds. */
    giftId: uuid().references(() => gift.id),
    giftCodeId: uuid().references(() => giftCode.id),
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
    // One grant and one expiry per month of a plan.
    uniqueIndex("credit_grant_allowance_grant_key")
      .on(table.allowanceId)
      .where(sql`${table.kind} = 'subscription'`),
    uniqueIndex("credit_grant_allowance_expiry_key")
      .on(table.allowanceId)
      .where(sql`${table.kind} = 'subscription_expiry'`),
    // Deleting a month's row (with its user) deletes its grants through this.
    index("credit_grant_allowance_id_idx").on(table.allowanceId),
    // One grant per credit pack order.
    uniqueIndex("credit_grant_pack_order_grant_key")
      .on(table.packOrderId)
      .where(sql`${table.kind} = 'credit_pack'`),
    index("credit_grant_pack_order_id_idx").on(table.packOrderId),
    // One grant and one refund per side of a referral.
    uniqueIndex("credit_grant_referral_key")
      .on(table.referralId, table.userId, table.kind)
      .where(sql`${table.referralId} is not null`),
    // One person has a gift once, whichever of its codes they enter.
    uniqueIndex("credit_grant_gift_key")
      .on(table.giftId, table.userId)
      .where(sql`${table.giftId} is not null`),
    index("credit_grant_gift_code_id_idx")
      .on(table.giftCodeId)
      .where(sql`${table.giftCodeId} is not null`),
    check(
      "credit_grant_gift_check",
      sql`(${table.kind} = 'gift') = (${table.giftId} is not null) and (${table.kind} = 'gift') = (${table.giftCodeId} is not null) and (${table.kind} <> 'gift' or ${table.amountMicros} > 0)`,
    ),
    check(
      "credit_grant_kind_check",
      sql`${table.kind} in ('signup', 'admin', 'subscription', 'subscription_topup', 'subscription_expiry', 'credit_pack', 'credit_pack_refund', 'referral', 'referral_refund', 'gift')`,
    ),
    check(
      "credit_grant_referral_check",
      sql`(${table.kind} in ('referral', 'referral_refund')) = (${table.referralId} is not null) and (${table.kind} <> 'referral' or ${table.amountMicros} > 0) and (${table.kind} <> 'referral_refund' or ${table.amountMicros} < 0)`,
    ),
    check(
      "credit_grant_signup_amount_check",
      sql`${table.kind} <> 'signup' or ${table.amountMicros} >= 0`,
    ),
    check(
      "credit_grant_subscription_amount_check",
      sql`(${table.kind} not in ('subscription', 'subscription_topup') or ${table.amountMicros} >= 0) and (${table.kind} <> 'subscription_expiry' or ${table.amountMicros} <= 0)`,
    ),
    check(
      "credit_grant_allowance_check",
      sql`(${table.kind} in ('subscription', 'subscription_topup', 'subscription_expiry')) = (${table.allowanceId} is not null)`,
    ),
    check(
      "credit_grant_pack_order_check",
      sql`(${table.kind} in ('credit_pack', 'credit_pack_refund')) = (${table.packOrderId} is not null)`,
    ),
    check(
      "credit_grant_pack_amount_check",
      sql`(${table.kind} <> 'credit_pack' or ${table.amountMicros} > 0) and (${table.kind} <> 'credit_pack_refund' or ${table.amountMicros} < 0)`,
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
