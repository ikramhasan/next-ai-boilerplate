import { sql } from "drizzle-orm";
import {
  bigint,
  check,
  date,
  index,
  integer,
  pgTable,
  text,
  uniqueIndex,
  uuid,
} from "drizzle-orm/pg-core";
// Relative, not `@/`: drizzle-kit loads schema files without tsconfig paths.
import { BILLING_INTERVALS } from "../../lib/billing/plans";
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

const REFERRAL_STATUSES = [
  "joined",
  "held",
  "review",
  "rewarded",
  "void",
] as const;
export type ReferralStatus = (typeof REFERRAL_STATUSES)[number];

/** Why an admin has to look before the inviter is paid. */
export type ReferralFlag =
  | "same-network"
  | "same-customer"
  | "cap"
  /** The provider does not know the payment. */
  | "payment-unknown"
  /** One of the accounts was suspended when the hold ended. */
  | "suspended";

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
    /**
     * `joined`: not paid for a plan yet. `held`: subscribed (`converted_at`), the
     * invitee has their credits, the inviter's wait until `due_at`.
     * `review`: they wait for an admin (`flags` says why). `rewarded`: both
     * have them. `void`: neither gets any more, and what was left of any
     * given was taken back (`void_reason`).
     */
    status: text({ enum: REFERRAL_STATUSES }).notNull().default("joined"),
    /** The terms as they were on joining: a later change does not apply. */
    referrerRewardMicros: bigint({ mode: "number" }).notNull(),
    inviteeRewardMicros: bigint({ mode: "number" }).notNull(),
    holdDays: integer().notNull(),
    /**
     * When the invitee's address was confirmed. Until then nobody is shown
     * the row: anyone can type someone else's address into a sign-up.
     */
    confirmedAt: timestamptz(),
    /**
     * The payment that earned the reward: the invitee's subscription, the
     * provider's payment id, and the period it was for. Moves only with a
     * change of term that restarts that period (`followPayment`).
     */
    subscriptionId: uuid(),
    paymentId: text(),
    paidInterval: text({ enum: BILLING_INTERVALS }),
    paidPeriodStart: timestamptz(),
    paidPeriodEnd: timestamptz(),
    convertedAt: timestamptz(),
    /** While `held`: when the scheduler next looks at it. */
    dueAt: timestamptz(),
    rewardedAt: timestamptz(),
    flags: text().array().$type<ReferralFlag[]>().notNull().default([]),
    /** `refunded`, `ended`, `disputed`, `deleted`, `rejected`. */
    voidReason: text(),
    createdAt: timestamptz().notNull().defaultNow(),
  },
  (table) => [
    index("referral_due_at_idx")
      .on(table.dueAt)
      .where(sql`${table.status} = 'held'`),
    index("referral_status_created_at_idx").on(table.status, table.createdAt),
    check(
      "referral_status_check",
      sql`${table.status} in ('joined', 'held', 'review', 'rewarded', 'void')`,
    ),
    check(
      "referral_terms_check",
      sql`${table.referrerRewardMicros} >= 0 and ${table.inviteeRewardMicros} >= 0 and ${table.holdDays} >= 0`,
    ),
    check(
      "referral_converted_check",
      sql`${table.status} = 'joined' or ${table.convertedAt} is not null or ${table.status} = 'void'`,
    ),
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

/**
 * An address a user invited by email. It stays "Invited" on their page
 * whether or not it has an account: that is never said.
 */
export const referralInvite = pgTable(
  "referral_invite",
  {
    id: primaryId(),
    userId: uuid()
      .notNull()
      .references(() => user.id, { onDelete: "cascade" }),
    /** As typed, trimmed and lower-cased. */
    email: text().notNull(),
    /** `mailboxOf(email)`: how a sign-up through the inviter finds it. */
    mailbox: text().notNull(),
    /** Set once it confirmed an account made through this inviter. */
    joinedAt: timestamptz(),
    createdAt: timestamptz().notNull().defaultNow(),
  },
  (table) => [
    uniqueIndex("referral_invite_user_id_mailbox_key").on(
      table.userId,
      table.mailbox,
    ),
  ],
);

/** Invite links opened by signed-out visitors, a day (UTC) in each row. */
export const referralDay = pgTable("referral_day", {
  day: date().primaryKey(),
  opened: integer().notNull(),
});

export type ReferralRow = typeof referral.$inferSelect;
