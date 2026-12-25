import { sql } from "drizzle-orm";
import {
  check,
  index,
  pgTable,
  text,
  uniqueIndex,
  uuid,
} from "drizzle-orm/pg-core";
// Relative, not `@/`: drizzle-kit loads schema files without tsconfig paths.
import {
  CANCEL_REASONS,
  type CancelReason,
  MAX_CANCEL_COMMENT_CHARS,
} from "../../lib/billing/cancel-answer";
import { BILLING_INTERVALS, PLAN_IDS } from "../../lib/billing/plans";
import { primaryId, timestamps, timestamptz } from "../columns";
import { user } from "./auth";
import { billingSubscription } from "./billing";

/*
 * Why someone cancelled their plan (`src/lib/billing/cancellations.ts`),
 * in their words. One row per cancellation that came with an answer; none
 * when they gave none. It decides nothing: `billing_subscription`, written
 * from the provider's snapshots, says whether a plan is ending.
 */

const quoted = (values: readonly string[]) =>
  sql.raw(values.map((value) => `'${value}'`).join(", "));

export const planCancellation = pgTable(
  "plan_cancellation",
  {
    id: primaryId(),
    userId: uuid()
      .notNull()
      .references(() => user.id, { onDelete: "cascade" }),
    subscriptionId: uuid()
      .notNull()
      .references(() => billingSubscription.id, { onDelete: "cascade" }),
    /** The plan they cancelled (a resumed one can change later). */
    plan: text({ enum: PLAN_IDS }).notNull(),
    interval: text({ enum: BILLING_INTERVALS }).notNull(),
    reasons: text().array().$type<CancelReason[]>().notNull().default([]),
    /** Null when they wrote nothing; never an empty string. */
    comment: text(),
    /** They took the cancellation back. The answer stays. */
    resumedAt: timestamptz(),
    ...timestamps(),
  },
  (table) => [
    // The cancellation in force has one answer; earlier ones keep theirs.
    uniqueIndex("plan_cancellation_in_force_key")
      .on(table.subscriptionId)
      .where(sql`${table.resumedAt} is null`),
    index("plan_cancellation_subscription_id_idx").on(table.subscriptionId),
    index("plan_cancellation_user_id_idx").on(table.userId),
    // The admin's list by date (read backwards: newest first).
    index("plan_cancellation_created_at_id_idx").on(table.createdAt, table.id),
    check(
      "plan_cancellation_plan_check",
      sql`${table.plan} in (${quoted(PLAN_IDS)})`,
    ),
    check(
      "plan_cancellation_interval_check",
      sql`${table.interval} in (${quoted(BILLING_INTERVALS)})`,
    ),
    check(
      "plan_cancellation_reasons_check",
      sql`${table.reasons} <@ array[${quoted(CANCEL_REASONS)}]::text[]`,
    ),
    check(
      "plan_cancellation_comment_length_check",
      sql`${table.comment} is null or char_length(${table.comment}) between 1 and ${sql.raw(String(MAX_CANCEL_COMMENT_CHARS))}`,
    ),
    check(
      "plan_cancellation_answered_check",
      sql`cardinality(${table.reasons}) > 0 or ${table.comment} is not null`,
    ),
  ],
);
