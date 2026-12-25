import { sql } from "drizzle-orm";
import {
  bigint,
  boolean,
  check,
  index,
  integer,
  jsonb,
  pgTable,
  text,
  uuid,
} from "drizzle-orm/pg-core";
// Relative, not `@/`: drizzle-kit loads schema files without tsconfig paths.
import { MAX_CREDIT_MARKUP_BPS } from "../../lib/ai/limits";
import { primaryId, timestamptz } from "../columns";
import { session, user } from "./auth";

/*
 * The admin system (`src/lib/admin/`, AGENTS.md "Admin").
 *
 * None of these tables is known to Better Auth (its adapter only gets the
 * tables of `auth.ts`), so no Better Auth endpoint, plugin or field can read
 * or write them.
 *
 * - `admin`: who holds admin power. Written ONLY by the CLI
 *   (`scripts/admin.mts`); no route, action, tool or workflow touches it
 *   (a test greps `src/` for writes). Being in it is not enough: the
 *   predicate in `src/lib/auth/session.ts` also needs a verified email,
 *   no active ban and two-factor on.
 * - `admin_event`: the admin audit log. Append-only from the app.
 * - `user_ban`, `app_setting`: what admins change.
 * - `admin_verification`: the passkey check that opens the admin area to
 *   one session for a while (`src/lib/auth/admin-verification.ts`).
 */

/** A row here is an admin grant. CLI-only. */
export const admin = pgTable("admin", {
  userId: uuid()
    .primaryKey()
    .references(() => user.id, { onDelete: "cascade" }),
  grantedAt: timestamptz().notNull().defaultNow(),
  /** Who granted it, e.g. `cli:<os user>`. */
  grantedBy: text().notNull(),
});

/**
 * One row per admin action (and per CLI grant or revoke), written in the
 * same transaction as the change. The target's email is copied so the
 * trail outlives a deleted account.
 */
export const adminEvent = pgTable(
  "admin_event",
  {
    id: primaryId(),
    createdAt: timestamptz().notNull().defaultNow(),
    /** The admin who acted; null for the CLI or a deleted account. */
    actorUserId: uuid().references(() => user.id, { onDelete: "set null" }),
    /** The admin's email at the time, or `cli`. */
    actorLabel: text().notNull(),
    /** e.g. `user.ban`, `settings.chat_enabled`, `admin.grant`. */
    action: text().notNull(),
    targetUserId: uuid().references(() => user.id, { onDelete: "set null" }),
    targetEmail: text(),
    /** Small non-secret context: the new value, the reason, counts. */
    details: jsonb().$type<Record<string, unknown>>(),
    ip: text(),
    userAgent: text(),
  },
  (table) => [
    index("admin_event_created_at_idx").on(table.createdAt),
    index("admin_event_target_user_id_created_at_idx").on(
      table.targetUserId,
      table.createdAt,
    ),
    index("admin_event_actor_user_id_created_at_idx").on(
      table.actorUserId,
      table.createdAt,
    ),
    index("admin_event_action_created_at_idx").on(
      table.action,
      table.createdAt,
    ),
  ],
);

/**
 * A suspended account. An expired ban (`expires_at` in the past) is not a
 * ban: every check compares with the current time, so nothing has to clean
 * it up. Unbanning deletes the row.
 */
export const userBan = pgTable(
  "user_ban",
  {
    userId: uuid()
      .primaryKey()
      .references(() => user.id, { onDelete: "cascade" }),
    /** Shown to admins only, never to the user. */
    reason: text().notNull(),
    bannedBy: uuid().references(() => user.id, { onDelete: "set null" }),
    createdAt: timestamptz().notNull().defaultNow(),
    /** Null: until lifted. */
    expiresAt: timestamptz(),
  },
  (table) => [index("user_ban_expires_at_idx").on(table.expiresAt)],
);

/**
 * App-wide switches: one row (`id = true`). A missing row means every
 * switch is at its default (on); the first change inserts it.
 */
export const appSetting = pgTable(
  "app_setting",
  {
    id: boolean().primaryKey().default(true),
    signupsEnabled: boolean().notNull().default(true),
    chatEnabled: boolean().notNull().default(true),
    /**
     * Markup on provider cost for credits, in basis points. Null: the
     * default (`DEFAULT_CREDIT_MARKUP_BPS`). Frozen on each `model_call`.
     */
    creditMarkupBps: integer(),
    /**
     * Credits granted once per account, in micro-credits. Null: the default
     * (`DEFAULT_SIGNUP_CREDIT_MICROS`). Read when the grant is issued.
     */
    signupCreditMicros: bigint({ mode: "number" }),
    /**
     * Whether "anyone with the link" works (`src/lib/sharing/access.ts`).
     * Off, public links open for invited people only; the shares keep their
     * setting, so turning it back on opens the same links again.
     */
    publicLinksEnabled: boolean().notNull().default(true),
    /** Whether invite links and codes work (`src/lib/referrals/`). */
    referralsEnabled: boolean().notNull().default(true),
    /**
     * What a referral is worth, for people who join from now on. Null: the
     * default (`src/lib/referrals/limits.ts`).
     */
    referrerRewardMicros: bigint({ mode: "number" }),
    inviteeRewardMicros: bigint({ mode: "number" }),
    referralHoldDays: integer(),
    /** Rewards per inviter in 30 days before an admin looks. */
    referralMonthlyCap: integer(),
    updatedBy: uuid().references(() => user.id, { onDelete: "set null" }),
    updatedAt: timestamptz().notNull().defaultNow(),
  },
  (table) => [
    check(
      "app_setting_referral_check",
      sql`coalesce(${table.referrerRewardMicros}, 0) >= 0 and coalesce(${table.inviteeRewardMicros}, 0) >= 0 and coalesce(${table.referralHoldDays}, 0) >= 0 and coalesce(${table.referralMonthlyCap}, 0) >= 0`,
    ),
    check("app_setting_single_row_check", sql`${table.id}`),
    check(
      "app_setting_credit_markup_bps_check",
      sql`${table.creditMarkupBps} is null or ${table.creditMarkupBps} between 0 and ${sql.raw(String(MAX_CREDIT_MARKUP_BPS))}`,
    ),
    check(
      "app_setting_signup_credit_micros_check",
      sql`${table.signupCreditMicros} is null or ${table.signupCreditMicros} >= 0`,
    ),
  ],
);

const EMAIL_DOMAIN_RULES = ["allow", "block"] as const;
export type EmailDomainRuleKind = (typeof EMAIL_DOMAIN_RULES)[number];

/**
 * An admin's decision about an email domain and its subdomains, over the
 * bundled list of disposable ones (`src/lib/auth/email-domains.ts`).
 */
export const emailDomainRule = pgTable(
  "email_domain_rule",
  {
    /** Lower-cased (`normalizeEmailDomain`). */
    domain: text().primaryKey(),
    rule: text({ enum: EMAIL_DOMAIN_RULES }).notNull(),
    createdAt: timestamptz().notNull().defaultNow(),
  },
  (table) => [
    check(
      "email_domain_rule_rule_check",
      sql`${table.rule} in ('allow', 'block')`,
    ),
    check(
      "email_domain_rule_domain_check",
      sql`${table.domain} = lower(btrim(${table.domain})) and length(${table.domain}) between 3 and 253`,
    ),
  ],
);

/**
 * The passkey check that opens the admin area to one session
 * (`src/lib/auth/admin-verification.ts`). One row per session, gone with
 * it (sign-out, revocation, a ban). `challenge` is the WebAuthn challenge
 * waiting for its answer (single use: taken back when the answer arrives);
 * `verified_at` is when a passkey of the session's own user last answered
 * one, with user verification; `enrolment_confirmed_at` is when the
 * password and the two-factor code were last proved on the session to add
 * the account's first passkey. Written only by that module.
 */
export const adminVerification = pgTable(
  "admin_verification",
  {
    sessionId: uuid()
      .primaryKey()
      .references(() => session.id, { onDelete: "cascade" }),
    userId: uuid()
      .notNull()
      .references(() => user.id, { onDelete: "cascade" }),
    challenge: text(),
    challengeExpiresAt: timestamptz(),
    verifiedAt: timestamptz(),
    enrolmentConfirmedAt: timestamptz(),
  },
  (table) => [index("admin_verification_user_id_idx").on(table.userId)],
);

export type AdminEvent = typeof adminEvent.$inferSelect;
