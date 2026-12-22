import "server-only";
import {
  and,
  count,
  countDistinct,
  desc,
  eq,
  gte,
  lt,
  min,
  type SQL,
  sql,
  sum,
} from "drizzle-orm";
import { alias } from "drizzle-orm/pg-core";
import { db } from "@/db/client";
import { appSetting } from "@/db/schema/admin";
import { user } from "@/db/schema/auth";
import { billingAllowance, billingSubscription } from "@/db/schema/billing";
import { creditGrant } from "@/db/schema/credit";
import {
  type ReferralFlag,
  type ReferralStatus,
  referral,
  referralDay,
} from "@/db/schema/referral";
import {
  CREDIT_VALUE_NANO_USD,
  MICRO_CREDITS_PER_CREDIT,
} from "@/lib/ai/limits";
import { ActionError } from "@/lib/auth/action";
import { type AdminContext, assertAdmin } from "@/lib/auth/session";
import { billingSource } from "@/lib/billing/config";
import { payApprovedReferral } from "@/lib/referrals/due";
import {
  NO_REFERRAL_TERMS_SET,
  type ReferralTerms,
  type ReferralTermsSetting,
  referralTermsOf,
} from "@/lib/referrals/limits";
import { lockGoodAccount, voidReferral } from "@/lib/referrals/rewards";
import { insertAdminEvent, requestOrigin } from "./audit";
import { readAppSettings } from "./enforcement";
import type { AdminReferralFilters, RevenueRange } from "./filters";
import { revenueWindow } from "./revenue-math";

/*
 * Referrals for admins (`/admin/referrals`, AGENTS.md "Referrals"): the
 * figures over a range of UTC days, the list, and the changes (terms,
 * approving and rejecting a reward). Accounts and credits only.
 */

export interface AdminReferralFigures {
  firstDay: string;
  lastDay: string;
  /** Invite links opened by signed-out visitors (robots included). */
  opened: number;
  joined: number;
  /** Of those who joined in the range, how many subscribed since. */
  converted: number;
  /** Everyone else who signed up in the range, and how many subscribed. */
  others: number;
  othersConverted: number;
  /** Credits given for referrals in the range, less those taken back. */
  creditMicros: number;
  /** What those cost at most, at today's markup, once all are used. */
  costNanoUsd: number;
  /** Months paid in the range by people who were invited, at list price. */
  revenueCents: number;
  topInviters: {
    id: string;
    name: string;
    email: string;
    joined: number;
    converted: number;
  }[];
}

const converted = sql`${referral.convertedAt} is not null`;

export async function getReferralFigures(
  admin: AdminContext,
  range: RevenueRange,
): Promise<AdminReferralFigures> {
  assertAdmin(admin);
  const [first] = await db
    .select({ at: min(referral.createdAt) })
    .from(referral);
  const window = revenueWindow(range, new Date(), first?.at ?? null);
  const { from, to } = window;
  const within = (column: Parameters<typeof gte>[0]): SQL | undefined =>
    and(gte(column, from), lt(column, to));
  const invited = sql`exists (select 1 from ${referral}
    where ${referral.inviteeId} = ${user.id})`;
  const subscribed = sql`exists (select 1 from ${billingAllowance}
    join ${billingSubscription}
      on ${billingSubscription.id} = ${billingAllowance.subscriptionId}
    where ${billingAllowance.userId} = ${user.id}
      and ${billingSubscription.source} = ${billingSource()})`;
  const [opens, [joins], [others], [credits], [revenue], top, settings] =
    await Promise.all([
      db
        .select({ opened: sum(referralDay.opened) })
        .from(referralDay)
        .where(
          and(
            gte(referralDay.day, window.firstDay),
            sql`${referralDay.day} <= ${window.lastDay}`,
          ),
        ),
      db
        .select({
          joined: count(),
          converted: sql<number>`count(*) filter (where ${converted})`.mapWith(
            Number,
          ),
        })
        .from(referral)
        .where(within(referral.createdAt)),
      db
        .select({
          total: count(),
          converted: sql<number>`count(*) filter (where ${subscribed})`.mapWith(
            Number,
          ),
        })
        .from(user)
        .where(
          and(
            within(user.createdAt),
            eq(user.emailVerified, true),
            sql`not ${invited}`,
          ),
        ),
      db
        .select({ micros: sum(creditGrant.amountMicros) })
        .from(creditGrant)
        .where(
          and(
            sql`${creditGrant.referralId} is not null`,
            within(creditGrant.createdAt),
          ),
        ),
      db
        .select({ cents: sum(billingAllowance.mrrCents) })
        .from(billingAllowance)
        .innerJoin(
          billingSubscription,
          eq(billingSubscription.id, billingAllowance.subscriptionId),
        )
        .innerJoin(referral, eq(referral.inviteeId, billingAllowance.userId))
        .where(
          and(
            eq(billingSubscription.source, billingSource()),
            within(billingAllowance.periodStart),
          ),
        ),
      db
        .select({
          id: user.id,
          name: user.name,
          email: user.email,
          joined: countDistinct(referral.id),
          converted: sql<number>`count(*) filter (where ${converted})`.mapWith(
            Number,
          ),
        })
        .from(referral)
        .innerJoin(user, eq(user.id, referral.referrerId))
        .where(within(referral.createdAt))
        .groupBy(user.id)
        .orderBy(
          sql`count(*) filter (where ${converted}) desc`,
          desc(countDistinct(referral.id)),
          user.id,
        )
        .limit(5),
      readAppSettings(),
    ]);
  const creditMicros = Number(credits?.micros ?? 0);
  return {
    firstDay: window.firstDay,
    lastDay: window.lastDay,
    opened: Number(opens[0]?.opened ?? 0),
    joined: joins?.joined ?? 0,
    converted: joins?.converted ?? 0,
    others: others?.total ?? 0,
    othersConverted: others?.converted ?? 0,
    creditMicros,
    costNanoUsd: Math.round(
      ((creditMicros / MICRO_CREDITS_PER_CREDIT) *
        CREDIT_VALUE_NANO_USD *
        10_000) /
        (10_000 + settings.creditMarkupBps),
    ),
    revenueCents: Number(revenue?.cents ?? 0),
    topInviters: top,
  };
}

export interface AdminReferralPerson {
  id: string;
  name: string;
  email: string;
}

export interface AdminReferralRow {
  id: string;
  status: ReferralStatus;
  flags: ReferralFlag[];
  voidReason: string | null;
  createdAt: Date;
  dueAt: Date | null;
  /** Null once their account is gone. */
  referrer: AdminReferralPerson | null;
  invitee: AdminReferralPerson | null;
}

export interface AdminReferralList {
  rows: AdminReferralRow[];
  total: number;
  /** Rewards waiting for an admin, whatever the filter. */
  inReview: number;
  page: number;
  pageSize: number;
  pageCount: number;
}

export async function listAdminReferrals(
  admin: AdminContext,
  filters: AdminReferralFilters,
): Promise<AdminReferralList> {
  assertAdmin(admin);
  const where = filters.status
    ? eq(referral.status, filters.status)
    : undefined;
  const [[totals], [review]] = await Promise.all([
    db.select({ total: count() }).from(referral).where(where),
    db
      .select({ total: count() })
      .from(referral)
      .where(eq(referral.status, "review")),
  ]);
  const total = totals?.total ?? 0;
  const pageCount = Math.max(1, Math.ceil(total / filters.pageSize));
  const page = Math.min(filters.page, pageCount);
  const inviter = alias(user, "inviter");
  const invitee = alias(user, "invitee");
  const rows = await db
    .select({
      id: referral.id,
      status: referral.status,
      flags: referral.flags,
      voidReason: referral.voidReason,
      createdAt: referral.createdAt,
      dueAt: referral.dueAt,
      referrer: { id: inviter.id, name: inviter.name, email: inviter.email },
      invitee: { id: invitee.id, name: invitee.name, email: invitee.email },
    })
    .from(referral)
    .leftJoin(inviter, eq(inviter.id, referral.referrerId))
    .leftJoin(invitee, eq(invitee.id, referral.inviteeId))
    .where(where)
    .orderBy(desc(referral.createdAt), desc(referral.id))
    .limit(filters.pageSize)
    .offset((page - 1) * filters.pageSize);
  return {
    rows,
    total,
    inReview: review?.total ?? 0,
    page,
    pageSize: filters.pageSize,
    pageCount,
  };
}

/** The referral as an admin acts on it, with both sides for the audit log. */
async function reviewable(id: string) {
  const inviter = alias(user, "inviter");
  const [row] = await db
    .select({
      status: referral.status,
      inviteeId: referral.inviteeId,
      inviteeEmail: user.email,
      referrerId: inviter.id,
      referrerEmail: inviter.email,
      micros: referral.referrerRewardMicros,
    })
    .from(referral)
    .leftJoin(user, eq(user.id, referral.inviteeId))
    .leftJoin(inviter, eq(inviter.id, referral.referrerId))
    .where(eq(referral.id, id));
  if (!(row && (row.status === "held" || row.status === "review"))) {
    throw new ActionError(404, "admin.errors.referralSettled");
  }
  return row;
}

type Reviewed = Awaited<ReturnType<typeof reviewable>>;

/** Nobody decides about credits for themselves. */
function refuseOwn(admin: AdminContext, row: Reviewed) {
  if (row.referrerId === admin.user.id || row.inviteeId === admin.user.id) {
    throw new ActionError(400, "admin.errors.ownAccount");
  }
}

function eventOf(row: Reviewed) {
  return {
    target:
      row.referrerId && row.referrerEmail
        ? { id: row.referrerId, email: row.referrerEmail }
        : null,
    details: { inviteeEmail: row.inviteeEmail, micros: row.micros },
  };
}

/**
 * Pay the inviter now. The decision is recorded first: paying asks the
 * provider about the payment, and may find it returned (`outcome`).
 */
export async function approveReferral(
  admin: AdminContext,
  input: { id: string },
): Promise<{ outcome: "rewarded" | "void" }> {
  assertAdmin(admin);
  const origin = await requestOrigin();
  const row = await reviewable(input.id);
  refuseOwn(admin, row);
  await db.transaction((tx) =>
    insertAdminEvent(tx, {
      admin,
      origin,
      action: "referral.approve",
      ...eventOf(row),
    }),
  );
  const outcome = await payApprovedReferral(input.id);
  if (outcome === "gone") {
    // Paid or voided meanwhile (the payment turned out returned).
    return { outcome: "void" };
  }
  return { outcome: outcome === "rewarded" ? "rewarded" : "void" };
}

/** Pay nobody, and take back what the invited person has left of theirs. */
export async function rejectReferral(
  admin: AdminContext,
  input: { id: string },
): Promise<{ rejected: true }> {
  assertAdmin(admin);
  const origin = await requestOrigin();
  const seen = await reviewable(input.id);
  refuseOwn(admin, seen);
  return db.transaction(async (tx) => {
    // The invited person first, then the row, as `rewards.ts` locks.
    await lockGoodAccount(tx, seen.inviteeId);
    const [row] = await tx
      .select()
      .from(referral)
      .where(eq(referral.id, input.id))
      .for("update");
    if (!(row && (row.status === "held" || row.status === "review"))) {
      throw new ActionError(404, "admin.errors.referralSettled");
    }
    await voidReferral(tx, row, "rejected");
    await insertAdminEvent(tx, {
      admin,
      origin,
      action: "referral.reject",
      ...eventOf(seen),
    });
    return { rejected: true };
  });
}

/** What a referral is worth from now on; null fields restore the default. */
export async function setReferralTerms(
  admin: AdminContext,
  terms: ReferralTermsSetting,
): Promise<ReferralTerms> {
  assertAdmin(admin);
  const origin = await requestOrigin();
  return db.transaction(async (tx) => {
    await tx.insert(appSetting).values({ id: true }).onConflictDoNothing();
    const [previous] = await tx
      .select({
        referrerRewardMicros: appSetting.referrerRewardMicros,
        inviteeRewardMicros: appSetting.inviteeRewardMicros,
        holdDays: appSetting.referralHoldDays,
        monthlyCap: appSetting.referralMonthlyCap,
      })
      .from(appSetting)
      .where(eq(appSetting.id, true))
      .for("update");
    await tx
      .update(appSetting)
      .set({
        referrerRewardMicros: terms.referrerRewardMicros,
        inviteeRewardMicros: terms.inviteeRewardMicros,
        referralHoldDays: terms.holdDays,
        referralMonthlyCap: terms.monthlyCap,
        updatedBy: admin.user.id,
        updatedAt: new Date(),
      })
      .where(eq(appSetting.id, true));
    const inForce = referralTermsOf(terms);
    await insertAdminEvent(tx, {
      admin,
      origin,
      action: "settings.referral_terms",
      details: {
        previous: referralTermsOf(previous ?? NO_REFERRAL_TERMS_SET),
        terms: inForce,
      },
    });
    return inForce;
  });
}
