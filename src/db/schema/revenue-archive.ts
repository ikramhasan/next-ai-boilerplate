import { sql } from "drizzle-orm";
import {
  bigint,
  check,
  index,
  integer,
  pgTable,
  text,
  uuid,
} from "drizzle-orm/pg-core";
// Relative, not `@/`: drizzle-kit loads schema files without tsconfig paths.
import { BILLING_INTERVALS, PLAN_IDS } from "../../lib/billing/plans";
import { BILLING_SOURCES } from "../../lib/billing/types";
import { primaryId, timestamptz } from "../columns";

/*
 * What a deleted account contributed to the admin revenue figures
 * (`src/lib/admin/revenue.ts`, docs/architecture.md "Revenue"), kept so
 * that deleting an account does not rewrite revenue history: its paid
 * months, its credit pack sales and when it signed up.
 *
 * Anonymous: no reference to the user (the account gets a new random id,
 * never its user id, which the provider still holds in its metadata), no
 * email, no provider ids, no amounts the provider reported. Dates, plans
 * and list prices only, like the `charge` rows that outlive their user.
 *
 * Written only by the `revenue_archive_account` trigger on `user` (the
 * migration `0027_revenue-archive.sql`), in the transaction that deletes
 * the account, whatever deletes it. Nothing in the app writes or deletes
 * these rows.
 */

const quoted = (values: readonly string[]) =>
  sql.raw(values.map((value) => `'${value}'`).join(", "));

export const revenueArchiveAccount = pgTable(
  "revenue_archive_account",
  {
    /** Random, made at deletion: not the user's id. */
    id: uuid().primaryKey(),
    /** When the account was made; null for an admin's (not a sign-up). */
    signedUpAt: timestamptz(),
    deletedAt: timestamptz().notNull(),
  },
  (table) => [
    index("revenue_archive_account_signed_up_idx").on(table.signedUpAt),
  ],
);

/**
 * A paid month of a deleted account, as `billing_allowance` had it, with
 * its end fixed: closed when it was, else at the deletion.
 */
export const revenueArchiveMonth = pgTable(
  "revenue_archive_month",
  {
    id: primaryId(),
    accountId: uuid()
      .notNull()
      .references(() => revenueArchiveAccount.id, { onDelete: "cascade" }),
    source: text({ enum: BILLING_SOURCES }).notNull(),
    plan: text({ enum: PLAN_IDS }).notNull(),
    interval: text({ enum: BILLING_INTERVALS }).notNull(),
    periodStart: timestamptz().notNull(),
    periodEnd: timestamptz().notNull(),
    /** When it stopped counting: its end, or earlier if closed earlier. */
    finish: timestamptz().notNull(),
    mrrCents: integer(),
    upgradedAt: timestamptz(),
    upgradedFromPlan: text({ enum: PLAN_IDS }),
    upgradedFromMrrCents: integer(),
  },
  (table) => [
    index("revenue_archive_month_account_period_idx").on(
      table.accountId,
      table.periodStart,
    ),
    index("revenue_archive_month_source_idx").on(
      table.source,
      table.periodStart,
    ),
    check(
      "revenue_archive_month_source_check",
      sql`${table.source} in (${quoted(BILLING_SOURCES)})`,
    ),
    check(
      "revenue_archive_month_period_check",
      sql`${table.periodEnd} > ${table.periodStart}`,
    ),
  ],
);

/**
 * A deleted account's credit pack sale (`orders` 1) or refund (`orders`
 * 0, negative cents), at its list price.
 */
export const revenueArchivePack = pgTable(
  "revenue_archive_pack",
  {
    id: primaryId(),
    accountId: uuid()
      .notNull()
      .references(() => revenueArchiveAccount.id, { onDelete: "cascade" }),
    source: text({ enum: BILLING_SOURCES }).notNull(),
    at: timestamptz().notNull(),
    cents: bigint({ mode: "number" }).notNull(),
    orders: integer().notNull(),
  },
  (table) => [
    index("revenue_archive_pack_source_at_idx").on(table.source, table.at),
    index("revenue_archive_pack_account_id_idx").on(table.accountId),
    check(
      "revenue_archive_pack_source_check",
      sql`${table.source} in (${quoted(BILLING_SOURCES)})`,
    ),
    check("revenue_archive_pack_orders_check", sql`${table.orders} in (0, 1)`),
  ],
);
