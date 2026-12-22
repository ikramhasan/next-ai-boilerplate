import "server-only";
import {
  and,
  count,
  countDistinct,
  desc,
  eq,
  gte,
  isNotNull,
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
import { payApprovedReferral, type ReferralOutcome } from "@/lib/referrals/due";
import {
  NO_REFERRAL_TERMS_SET,
  type ReferralTerms,
  type ReferralTermsSetting,
  referralTermsOf,
} from "@/lib/referrals/limits";
import { lockReferral, voidReferral } from "@/lib/referrals/rewards";
import { insertAdminEvent, requestOrigin } from "./audit";
import { readAppSettings } from "./enforcement";
import type { AdminReferralFilters, RevenueRange } from "./filters";
import { paidCentsOf } from "./revenue";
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
  /** Of `/admin/revenue`'s revenue in the range, what invited people paid. */
  revenueCents: number;
  topInviters: {
    id: string;
    name: string;
    email: string;
    joined: number;
    converted: number;
  }[];
}

/** Unconfirmed sign-ups may be anyone's address; nobody counts them. */
const confirmed = isNotNull(referral.confirmedAt);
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
  const [opens, [joins], [others], [credits], revenueCents, top, settings] =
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
        .where(and(within(referral.createdAt), confirmed)),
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
      paidCentsOf(
        sql`user_id in (select ${referral.inviteeId} from ${referral})`,
        from,
        to,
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
        .where(and(within(referral.createdAt), confirmed))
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
    revenueCents,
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
  const where = and(
    confirmed,
    filters.status ? eq(referral.status, filters.status) : undefined,
  );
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

export type ApprovalOutcome = Exclude<ReferralOutcome, "gone" | "review">;

/**
 * Pay the inviter now. The provider is asked about the payment first; the
 * credits and the audit row are one transaction, so an approval is on
 * record only if it paid. Otherwise `outcome` says why it did not.
 */
export async function approveReferral(
  admin: AdminContext,
  input: { id: string },
): Promise<{ outcome: ApprovalOutcome }> {
  assertAdmin(admin);
  const origin = await requestOrigin();
  const row = await reviewable(input.id);
  refuseOwn(admin, row);
  const outcome = await payApprovedReferral(input.id, (tx) =>
    insertAdminEvent(tx, {
      admin,
      origin,
      action: "referral.approve",
      ...eventOf(row),
    }),
  );
  if (outcome === "gone" || outcome === "review") {
    throw new ActionError(404, "admin.errors.referralSettled");
  }
  return { outcome };
}

/**
 * Pay nobody, and take back what the invited person has left of theirs,
 * unless it is only the inviter who was suspended.
 */
export async function rejectReferral(
  admin: AdminContext,
  input: { id: string },
): Promise<{ rejected: true }> {
  assertAdmin(admin);
  const origin = await requestOrigin();
  const seen = await reviewable(input.id);
  refuseOwn(admin, seen);
  return db.transaction(async (tx) => {
    const locked = await lockReferral(tx, input);
    const row = locked?.row;
    if (!(row && (row.status === "held" || row.status === "review"))) {
      throw new ActionError(404, "admin.errors.referralSettled");
    }
    await voidReferral(tx, row, "rejected", {
      // A suspended inviter is not the invited person's doing.
      inviteeKeeps:
        locked.referrer === "suspended" && locked.invitee === "good",
    });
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
