import "server-only";
import {
  and,
  asc,
  eq,
  inArray,
  isNotNull,
  isNull,
  lte,
  ne,
  or,
  sql,
} from "drizzle-orm";
import { db } from "@/db/client";
import { userBan } from "@/db/schema/admin";
import { user } from "@/db/schema/auth";
import {
  type AutoTopUpChargeRow,
  type AutoTopUpRow,
  autoTopUp,
  autoTopUpCharge,
  billingSubscription,
  creditPackOrder,
} from "@/db/schema/billing";
import { charge as chargeView } from "@/db/schema/chat";
import { creditGrant } from "@/db/schema/credit";
import { MICRO_CREDITS_PER_CREDIT } from "@/lib/ai/limits";
import { billingUrl } from "@/lib/auth/links";
import { emailLocale } from "@/lib/auth/notices";
import { appOrigin } from "@/lib/auth/route";
import { getCreditBalance } from "@/lib/credits/balance";
import { sendEmail } from "@/lib/email/send";
import {
  autoTopUpOffTemplate,
  autoTopUpPaidTemplate,
  type EmailContent,
} from "@/lib/email/templates";
import { localOnly, log } from "@/lib/log";
import { ledgerTotals, lockUser } from "./allowance";
import {
  type AutoTopUpChoice,
  type AutoTopUpView,
  expectedCents,
  isAllowedChoice,
  isWorthTelling,
  verdictOf,
} from "./auto-top-up";
import { switchOff } from "./auto-top-up-state";
import { getBackend } from "./backend";
import { autoTopUpEnabled, billingSource } from "./config";
import type { SavedCardCharge } from "./creem-schemas";
import { BillingRefusal, BillingUpstreamError } from "./errors";
import {
  PACK_CHECK_DELAYS_MS,
  TOP_UP_BATCH_SIZE,
  TOP_UP_CHECK_DELAY_MS,
  TOP_UP_CLOCK_SKEW_MS,
  TOP_UP_CONCURRENCY,
  TOP_UP_FOLLOW_MS,
  TOP_UP_LOOK_AGAIN_MS,
  TOP_UP_NOTICE_GIVE_UP_MS,
  TOP_UP_NOTICE_RETRY_MS,
  TOP_UP_REPLACED_MS,
  TOP_UP_RESEND_MS,
} from "./limits";
import { providerLink } from "./manage";
import { CREDIT_PACKS, currentPackId, type PackId } from "./packs";
import {
  packRefusal,
  syncPackCheckout,
  unwatchOldCheckouts,
} from "./packs-store";
import { autoPackProductIdFor } from "./products";
import { sameInstant } from "./state";
import { findLiveSubscription } from "./sync";
import { LIVE_STATUSES } from "./types";

/*
 * Auto top-up (AGENTS.md "Billing"): buy a credit pack on the user's saved
 * card when their balance is low, up to the monthly limit they set.
 *
 * It spends someone's money while they are not looking, so:
 *
 * - A purchase is a row (`auto_top_up_charge`) before it is a request.
 *   Writing it, under the user's lock, is where everything is decided
 *   (`mayBuy`): on, plan paid, balance low, price as agreed, room under the
 *   limit, nothing else open. A unique index allows one open row a user,
 *   so any number of answers on any number of servers make one purchase.
 * - The row's id is the provider's idempotency key. A charge that timed
 *   out may have happened: it is found out by sending the same request
 *   with the same key, which can never charge twice, and only while a
 *   purchase would be right anyway. Until it is known nothing else is
 *   bought.
 * - Credits come from the pack store alone, from the checkout and payment
 *   the provider made for the charge (`syncPackCheckout`), like any pack's.
 *
 * Nothing here is ever awaited by an answer: it is set off after a model
 * call (`nudgeAutoTopUp`) and by the scheduler every minute.
 */

type Transaction = Parameters<Parameters<typeof db.transaction>[0]>[0];

const msFromNow = (ms: number) =>
  sql`now() + make_interval(secs => ${ms / 1000})`;

/** The start of the calendar month in UTC, as the provider counts too. */
const MONTH_START = sql`date_trunc('month', now() at time zone 'UTC') at time zone 'UTC'`;

const mine = (userId: string) =>
  and(eq(autoTopUp.source, billingSource()), eq(autoTopUp.userId, userId));

/**
 * What automatic purchases took this month: by the day each was settled,
 * so one that straddles midnight counts in the month it was charged in. A
 * charge whose fate is unknown counts as if it went through.
 */
async function spentThisMonth(
  tx: Transaction | typeof db,
  userId: string,
): Promise<number> {
  const result = await tx.execute<{ spent: string }>(sql`
    select coalesce(sum(coalesce(${autoTopUpCharge.paidCents}, ${autoTopUpCharge.expectedCents})), 0) as spent
    from ${autoTopUpCharge}
    where ${autoTopUpCharge.userId} = ${userId}
      and ${autoTopUpCharge.source} = ${billingSource()}
      and ${autoTopUpCharge.status} in ('paid', 'unknown')
      and ${autoTopUpCharge.settledAt} >= ${MONTH_START}
  `);
  return Number(result.rows[0]?.spent ?? 0);
}

const expectedFor = (row: AutoTopUpRow) =>
  expectedCents(row.priceCents, {
    priceCents: row.lastPriceCents,
    paidCents: row.lastPaidCents,
  });

/** Whether the pack is still sold as the user agreed to it. */
function soldAsAgreed(row: AutoTopUpRow): PackId | null {
  const pack = currentPackId(row.pack);
  return pack &&
    CREDIT_PACKS[pack].priceCents === row.priceCents &&
    CREDIT_PACKS[pack].credits * MICRO_CREDITS_PER_CREDIT === row.creditMicros
    ? pack
    : null;
}

/**
 * Whether the plan lets a pack be bought without asking: `yes`, `later`
 * (a failed payment, a pause, a plan the user is leaving, a period whose
 * payment went back, or one that is over and whose renewal we have not
 * heard of: its credits may be seconds away), or `ended`.
 */
async function planStanding(
  tx: Transaction | typeof db,
  userId: string,
): Promise<"yes" | "later" | "ended"> {
  const [subscription] = await tx
    .select({
      status: billingSubscription.status,
      currentPeriodStart: billingSubscription.currentPeriodStart,
      refundedPeriodStart: billingSubscription.refundedPeriodStart,
      inPeriod: sql<boolean>`${billingSubscription.currentPeriodEnd} > now()`,
    })
    .from(billingSubscription)
    .where(
      and(
        eq(billingSubscription.source, billingSource()),
        eq(billingSubscription.userId, userId),
        inArray(billingSubscription.status, [...LIVE_STATUSES]),
      ),
    )
    .limit(1);
  if (!subscription) {
    return "ended";
  }
  const paid =
    subscription.status === "active" || subscription.status === "trialing";
  const refunded = sameInstant(
    subscription.refundedPeriodStart,
    subscription.currentPeriodStart,
  );
  return paid && !refunded && subscription.inPeriod ? "yes" : "later";
}

async function isSuspended(tx: Transaction, userId: string): Promise<boolean> {
  const [ban] = await tx
    .select({ userId: userBan.userId })
    .from(userBan)
    .where(
      and(
        eq(userBan.userId, userId),
        or(isNull(userBan.expiresAt), sql`${userBan.expiresAt} > now()`),
      ),
    );
  return ban !== undefined;
}

/**
 * The one decision: may a pack be bought on this user's card right now?
 * Their setting, locked, when it may. Everything that decides is read
 * under the user's lock, which every grant and every other purchase takes.
 * Switches it off when it can never be right again without the user.
 */
async function mayBuy(
  tx: Transaction,
  userId: string,
): Promise<AutoTopUpRow | null> {
  if (!(await lockUser(tx, userId))) {
    return null;
  }
  const [row] = await tx
    .select()
    .from(autoTopUp)
    .where(mine(userId))
    .for("update");
  if (!(row?.enabled && row.customerId)) {
    return null;
  }
  const { grantedMicros, usedMicros } = await ledgerTotals(tx, userId);
  if (grantedMicros - usedMicros >= row.thresholdMicros) {
    return null;
  }
  if (!soldAsAgreed(row)) {
    await switchOff(tx, userId, "price");
    return null;
  }
  const standing = await planStanding(tx, userId);
  if (standing === "ended") {
    await switchOff(tx, userId, "plan");
    return null;
  }
  const blocked =
    standing === "later" ||
    (await isSuspended(tx, userId)) ||
    (await spentThisMonth(tx, userId)) + expectedFor(row) >
      row.monthlyLimitCents;
  if (blocked) {
    await tx
      .update(autoTopUp)
      .set({ holdUntil: msFromNow(TOP_UP_LOOK_AGAIN_MS) })
      .where(eq(autoTopUp.id, row.id));
    return null;
  }
  return row;
}

/** Write a purchase down, if one is due. Null: nothing to buy. */
function claimPurchase(
  userId: string,
  agreed: { pack: string; productId: string },
): Promise<AutoTopUpChargeRow | null> {
  return db.transaction(async (tx) => {
    const row = await mayBuy(tx, userId);
    // The pack may have been changed since its product was looked up.
    if (!(row?.customerId && row.cardKey) || row.pack !== agreed.pack) {
      return null;
    }
    const [claimed] = await tx
      .insert(autoTopUpCharge)
      .values({
        userId,
        source: billingSource(),
        cardKey: row.cardKey,
        customerId: row.customerId,
        productId: agreed.productId,
        consentId: row.consentId,
        pack: row.pack,
        priceCents: row.priceCents,
        creditMicros: row.creditMicros,
        expectedCents: expectedFor(row),
        nextCheckAt: msFromNow(TOP_UP_CHECK_DELAY_MS),
      })
      // One is open already: that one is the purchase.
      .onConflictDoNothing()
      .returning();
    return claimed ?? null;
  });
}

/**
 * No money was taken, says the provider: close the purchase, and switch
 * auto top-up off or leave it alone for a while, by the reason.
 */
async function closeFailed(
  purchase: AutoTopUpChargeRow,
  code: string | null,
): Promise<void> {
  const verdict = verdictOf(code);
  await db.transaction(async (tx) => {
    if (!(await lockUser(tx, purchase.userId))) {
      return;
    }
    const [closed] = await tx
      .update(autoTopUpCharge)
      .set({
        status: "failed",
        failure: code ?? "declined",
        settledAt: sql`now()`,
        nextCheckAt: null,
      })
      .where(
        and(
          eq(autoTopUpCharge.id, purchase.id),
          eq(autoTopUpCharge.status, "open"),
        ),
      )
      .returning({ id: autoTopUpCharge.id });
    const [row] = await tx
      .select()
      .from(autoTopUp)
      .where(mine(purchase.userId))
      .for("update");
    // The failure of a card the user has replaced since says nothing.
    if (!closed || row?.cardKey !== purchase.cardKey) {
      return;
    }
    if ("off" in verdict) {
      await switchOff(tx, purchase.userId, verdict.off, {
        forgetCard: verdict.forgetCard,
      });
    } else {
      await tx
        .update(autoTopUp)
        .set({ holdUntil: msFromNow(verdict.holdMs) })
        .where(eq(autoTopUp.id, row.id));
    }
  });
  if ("holdMs" in verdict && verdict.operator) {
    log.error(
      `[billing] the store could not charge a saved card (${code}): auto top-up waits`,
    );
  }
}

/**
 * Whether the purchase is still what the user has set: the same card, pack
 * and price. One that is not is never sent again, and what becomes of it
 * says nothing about what they have set since.
 */
async function isCurrent(
  database: Transaction | typeof db,
  purchase: AutoTopUpChargeRow,
): Promise<boolean> {
  const [row] = await database
    .select({
      cardKey: autoTopUp.cardKey,
      pack: autoTopUp.pack,
      priceCents: autoTopUp.priceCents,
    })
    .from(autoTopUp)
    .where(mine(purchase.userId));
  return row !== undefined && sameTerms(row, purchase);
}

const sameTerms = (
  row: Pick<AutoTopUpRow, "cardKey" | "pack" | "priceCents">,
  purchase: AutoTopUpChargeRow,
) =>
  row.cardKey === purchase.cardKey &&
  row.pack === purchase.pack &&
  row.priceCents === purchase.priceCents;

/** The provider never said what happened: stop, and leave it to a person. */
async function closeUnknown(purchase: AutoTopUpChargeRow): Promise<void> {
  const closed = await db.transaction(async (tx) => {
    if (!(await lockUser(tx, purchase.userId))) {
      return false;
    }
    const rows = await tx
      .update(autoTopUpCharge)
      .set({ status: "unknown", settledAt: sql`now()`, nextCheckAt: null })
      .where(
        and(
          eq(autoTopUpCharge.id, purchase.id),
          eq(autoTopUpCharge.status, "open"),
        ),
      )
      .returning({ id: autoTopUpCharge.id });
    if (rows.length > 0 && (await isCurrent(tx, purchase))) {
      await switchOff(tx, purchase.userId, "unknown");
    }
    return rows.length > 0;
  });
  if (closed) {
    log.error(
      `[billing] automatic purchase ${purchase.id} (charge ${purchase.chargeId ?? "never answered"}) was never settled: look for a payment by customer ${purchase.customerId} at the provider`,
    );
  }
}

/** Write down what the provider says about the charge, and act on it. */
async function applyCharge(
  purchase: AutoTopUpChargeRow,
  charge: SavedCardCharge,
): Promise<void> {
  if (charge.state === "declined" || charge.state === "expired") {
    await closeFailed(purchase, charge.declineCode);
    return;
  }
  const { checkoutId } = charge;
  const charged = charge.state === "charged";
  await db.transaction(async (tx) => {
    if (!(await lockUser(tx, purchase.userId))) {
      if (charged) {
        log.error(
          `[billing] saved card charge ${charge.id} was made for an account that no longer exists: refund it at the provider`,
        );
      }
      return;
    }
    await tx
      .update(autoTopUpCharge)
      .set({ chargeId: charge.id, ...(charged && { checkoutId }) })
      .where(
        and(
          eq(autoTopUpCharge.id, purchase.id),
          eq(autoTopUpCharge.status, "open"),
        ),
      );
    if (charge.consentId) {
      await tx
        .update(autoTopUp)
        .set({ consentId: charge.consentId })
        .where(
          and(mine(purchase.userId), eq(autoTopUp.cardKey, purchase.cardKey)),
        );
    }
    if (charged && checkoutId) {
      await tx
        .insert(creditPackOrder)
        .values({
          userId: purchase.userId,
          source: purchase.source,
          checkoutId,
          pack: purchase.pack,
          creditMicros: purchase.creditMicros,
          autoChargeId: purchase.id,
          nextCheckAt: msFromNow(PACK_CHECK_DELAYS_MS[0] ?? 0),
        })
        .onConflictDoNothing();
    }
  });
  if (charged && checkoutId) {
    // Grants the pack and settles the purchase; asked again if it cannot.
    await syncPackCheckout(checkoutId);
  }
}

/** The statuses the provider documents for a request it did not act on. */
const TURNED_AWAY: readonly number[] = [400, 401, 403, 404];

/** Ask the provider to charge the card, and take in the answer. */
async function send(purchase: AutoTopUpChargeRow): Promise<void> {
  try {
    const answer = await getBackend().chargeSavedCard({
      key: purchase.id,
      customerId: purchase.customerId,
      productId: purchase.productId,
      amountCents: purchase.priceCents,
      consentId: purchase.consentId,
    });
    if ("charge" in answer) {
      await applyCharge(purchase, answer.charge);
    } else if (purchase.sends === 1) {
      await closeFailed(purchase, answer.refused);
    } else {
      // Refused now, but an earlier request went unanswered and may have
      // charged: a refusal of this one says nothing about that one.
      log.warn(
        `[billing] automatic purchase ${purchase.id} was refused when asked again (${answer.refused}): still open`,
      );
    }
  } catch (error) {
    // The same for a request turned away as wrong (a bad key, no such
    // customer): only the very first one shows that nothing was charged.
    const turnedAway =
      error instanceof BillingUpstreamError &&
      TURNED_AWAY.includes(error.status ?? 0);
    if (turnedAway && purchase.sends === 1) {
      const code = (error as BillingUpstreamError).code;
      await closeFailed(
        purchase,
        code === "saved_card_charges_unavailable" ? code : "refused",
      );
      return;
    }
    log.warn(
      `[billing] automatic purchase ${purchase.id} has no answer yet (asked again later)`,
      error,
    );
  }
}

/**
 * Buy the user a pack if their balance is low and everything allows it.
 * Safe to call at any time, any number of times, from any server.
 */
export async function topUpIfLow(userId: string): Promise<void> {
  if (!autoTopUpEnabled()) {
    return;
  }
  const [row] = await db
    .select()
    .from(autoTopUp)
    .where(
      and(
        mine(userId),
        eq(autoTopUp.enabled, true),
        or(isNull(autoTopUp.holdUntil), lte(autoTopUp.holdUntil, sql`now()`)),
      ),
    );
  if (!row) {
    return;
  }
  // Settles a month that ended or began first: a renewal's credits count.
  const { remainingMicros } = await getCreditBalance(userId);
  if (remainingMicros >= row.thresholdMicros) {
    return;
  }
  const pack = currentPackId(row.pack);
  let productId = "";
  try {
    productId = pack ? await autoPackProductIdFor(pack) : "";
  } catch (error) {
    // The store's fault or the provider's: nobody is charged on a guess.
    log.error("[billing] no product to buy an automatic pack on", error);
    await db
      .update(autoTopUp)
      .set({ holdUntil: msFromNow(TOP_UP_LOOK_AGAIN_MS) })
      .where(eq(autoTopUp.id, row.id));
    return;
  }
  const purchase = await claimPurchase(userId, { pack: row.pack, productId });
  if (purchase) {
    await send(purchase);
  }
  await sendDueNotices(userId);
}

const nudged = new Set<string>();

/**
 * Something was just spent: look at the balance, without making anyone
 * wait. A model call ends every few seconds, so one look at a time per
 * user is enough; the scheduler sees whatever this misses.
 */
export function nudgeAutoTopUp(userId: string): void {
  if (!autoTopUpEnabled() || nudged.has(userId)) {
    return;
  }
  nudged.add(userId);
  void topUpIfLow(userId)
    .catch((error: unknown) => {
      log.warn("[billing] an auto top-up could not be looked at", error);
    })
    .finally(() => nudged.delete(userId));
}

/** Run `work` over `items`, a few at a time; a failure stops only its own. */
async function each<T>(
  items: T[],
  work: (item: T) => Promise<unknown>,
): Promise<void> {
  const queue = [...items];
  const worker = async () => {
    for (let item = queue.shift(); item !== undefined; item = queue.shift()) {
      try {
        await work(item);
      } catch (error) {
        log.warn("[billing] auto top-up work failed (tried again)", error);
      }
    }
  };
  await Promise.all(Array.from({ length: TOP_UP_CONCURRENCY }, worker));
}

/**
 * Whether the provider has a payment only this purchase can explain: made
 * since by its customer, for its product, and of no order of ours. That
 * decides whether to send the request again to someone who may have turned
 * this off, and a wrong yes would charge them: so no, whenever anything
 * else could explain it.
 */
async function wasCharged(purchase: AutoTopUpChargeRow): Promise<boolean> {
  // The customer may be someone else's by now: their payments are not ours.
  const [holder] = await db
    .select({ id: autoTopUp.id })
    .from(autoTopUp)
    .where(
      and(mine(purchase.userId), eq(autoTopUp.customerId, purchase.customerId)),
    );
  // An earlier purchase that was never settled could have been paid late.
  const [unsettled] = await db
    .select({ id: autoTopUpCharge.id })
    .from(autoTopUpCharge)
    .where(
      and(
        eq(autoTopUpCharge.userId, purchase.userId),
        eq(autoTopUpCharge.customerId, purchase.customerId),
        eq(autoTopUpCharge.status, "unknown"),
      ),
    )
    .limit(1);
  if (!holder || unsettled) {
    return false;
  }
  const payments = await getBackend().listPaymentIds({
    customerId: purchase.customerId,
    productId: purchase.productId,
    since: new Date(purchase.createdAt.getTime() - TOP_UP_CLOCK_SKEW_MS),
  });
  if (payments.length === 0) {
    return false;
  }
  // The user's own checkouts for such a product may have been paid without
  // our hearing. Asked after the payments were listed, so one of theirs on
  // the list is known when this is done. A failure here ends the attempt.
  const checkouts = await db
    .select({ checkoutId: creditPackOrder.checkoutId })
    .from(creditPackOrder)
    .where(
      and(
        eq(creditPackOrder.source, purchase.source),
        eq(creditPackOrder.userId, purchase.userId),
        ne(creditPackOrder.status, "paid"),
        isNotNull(creditPackOrder.topUpThresholdMicros),
      ),
    )
    .limit(TOP_UP_BATCH_SIZE);
  if (checkouts.length === TOP_UP_BATCH_SIZE) {
    return false;
  }
  for (const { checkoutId } of checkouts) {
    await syncPackCheckout(checkoutId);
  }
  const known = await db
    .select({ transactionId: creditPackOrder.transactionId })
    .from(creditPackOrder)
    .where(
      and(
        eq(creditPackOrder.source, purchase.source),
        inArray(creditPackOrder.transactionId, payments),
      ),
    );
  return payments.some((id) =>
    known.every((order) => order.transactionId !== id),
  );
}

/**
 * Send the same request again: when the first one is known to have charged
 * (the key then only returns that charge), or when a purchase would be
 * right anyway (the first may never have arrived, and this one charges).
 */
async function sendAgain(purchase: AutoTopUpChargeRow): Promise<void> {
  const charged = await wasCharged(purchase);
  const again = await db.transaction(async (tx) => {
    if (!charged) {
      const row = autoTopUpEnabled() ? await mayBuy(tx, purchase.userId) : null;
      if (!(row && sameTerms(row, purchase))) {
        return null;
      }
    }
    const [updated] = await tx
      .update(autoTopUpCharge)
      .set({ sends: sql`${autoTopUpCharge.sends} + 1` })
      .where(
        and(
          eq(autoTopUpCharge.id, purchase.id),
          eq(autoTopUpCharge.status, "open"),
        ),
      )
      .returning();
    return updated ?? null;
  });
  if (again) {
    await send(again);
  }
}

/** Find out what became of an open purchase. */
async function askAbout(purchase: AutoTopUpChargeRow): Promise<void> {
  const { chargeId, checkoutId } = purchase;
  if (checkoutId) {
    await syncPackCheckout(checkoutId);
  } else if (chargeId) {
    const charge = await getBackend().getSavedCardCharge(chargeId);
    if (charge) {
      await applyCharge(purchase, charge);
    }
  } else {
    await sendAgain(purchase);
  }
}

/** Ask about it, and give up once it has been asked about long enough. */
async function follow(purchase: AutoTopUpChargeRow): Promise<void> {
  const age = Date.now() - purchase.createdAt.getTime();
  // Without an answer, asking is sending its key: not once that is too old.
  if (purchase.chargeId || age < TOP_UP_RESEND_MS) {
    await askAbout(purchase);
  }
  const [now] = await db
    .select()
    .from(autoTopUpCharge)
    .where(eq(autoTopUpCharge.id, purchase.id));
  if (now?.status !== "open") {
    return;
  }
  let giveUpAfter = TOP_UP_FOLLOW_MS;
  if (!now.chargeId) {
    // One that will not be sent again holds up the ones that would be.
    giveUpAfter = (await isCurrent(db, now))
      ? TOP_UP_RESEND_MS
      : TOP_UP_REPLACED_MS;
  }
  if (age >= giveUpAfter) {
    await closeUnknown(now);
  }
}

/** Open purchases whose time has come, each taken by one server. */
export async function followOpenCharges(): Promise<number> {
  const due = db
    .select({ id: autoTopUpCharge.id })
    .from(autoTopUpCharge)
    .where(
      and(
        eq(autoTopUpCharge.source, billingSource()),
        eq(autoTopUpCharge.status, "open"),
        lte(autoTopUpCharge.nextCheckAt, sql`now()`),
      ),
    )
    .orderBy(asc(autoTopUpCharge.nextCheckAt))
    .limit(TOP_UP_BATCH_SIZE)
    .for("update", { skipLocked: true });
  const taken = await db
    .update(autoTopUpCharge)
    .set({
      // The older, the less often: a tenth of its age, up to an hour.
      nextCheckAt: sql`now() + least(greatest((now() - ${autoTopUpCharge.createdAt}) / 10, make_interval(secs => ${TOP_UP_CHECK_DELAY_MS / 1000})), interval '1 hour')`,
    })
    .where(inArray(autoTopUpCharge.id, due))
    .returning();
  await each(taken, follow);
  return taken.length;
}

/** Everyone whose balance is below their level and who may be looked at. */
async function usersRunningLow(): Promise<string[]> {
  const result = await db.execute<{ user_id: string }>(sql`
    select t.user_id from ${autoTopUp} t
    where t.source = ${billingSource()} and t.enabled
      and (t.hold_until is null or t.hold_until <= now())
      and not exists (select 1 from ${autoTopUpCharge} c
        where c.source = t.source and c.user_id = t.user_id
          and c.status = 'open')
      and (select coalesce(sum(g.amount_micros), 0) from ${creditGrant} g
            where g.user_id = t.user_id)
        - (select coalesce(sum(u.credit_micros), 0) from ${chargeView} u
            where u.user_id = t.user_id) < t.threshold_micros
    limit ${TOP_UP_BATCH_SIZE}
  `);
  return result.rows.map((row) => row.user_id);
}

/**
 * The scheduler's pass. What is under way is finished and told also after
 * the feature is switched off: only new purchases stop.
 */
export async function runAutoTopUps(): Promise<{
  followed: number;
  looked: number;
}> {
  const followed = await followOpenCharges();
  const low = autoTopUpEnabled() ? await usersRunningLow() : [];
  await each(low, topUpIfLow);
  await sendDueNotices();
  return { followed, looked: low.length };
}

/** Send one email, and only then forget that it was due. */
async function deliver(
  userId: string,
  messageId: string,
  content: (person: {
    name: string;
    locale: ReturnType<typeof emailLocale>;
  }) => EmailContent,
): Promise<boolean> {
  const [person] = await db
    .select({ email: user.email, name: user.name, locale: user.locale })
    .from(user)
    .where(eq(user.id, userId));
  if (!person) {
    return true;
  }
  try {
    await sendEmail(
      person.email,
      content({ name: person.name, locale: emailLocale(person) }),
      { messageId: `<${messageId}@${new URL(appOrigin()).hostname}>` },
    );
    return true;
  } catch (error) {
    log.error(
      "[billing] an auto top-up email could not be sent",
      localOnly(error instanceof Error ? error.message : String(error)),
    );
    return false;
  }
}

/**
 * Tell people what was bought, and when it was switched off. Kept on the
 * rows until sent, so a mail server that is down or a crash delays the
 * news and does not lose it.
 */
export async function sendDueNotices(userId?: string): Promise<void> {
  const retry = msFromNow(TOP_UP_NOTICE_RETRY_MS);
  const paid = await db
    .update(autoTopUpCharge)
    .set({ noticeDueAt: retry })
    .where(
      and(
        eq(autoTopUpCharge.source, billingSource()),
        lte(autoTopUpCharge.noticeDueAt, sql`now()`),
        userId ? eq(autoTopUpCharge.userId, userId) : undefined,
      ),
    )
    .returning();
  await each(paid, async (row) => {
    const sent = await deliver(row.userId, `top-up-${row.id}`, (person) =>
      autoTopUpPaidTemplate({
        ...person,
        creditMicros: row.creditMicros,
        paidCents: row.paidCents ?? row.expectedCents,
        url: billingUrl(),
      }),
    );
    if (sent || givenUp(row.settledAt)) {
      await db
        .update(autoTopUpCharge)
        .set({ noticeDueAt: null })
        .where(eq(autoTopUpCharge.id, row.id));
    }
  });
  const off = await db
    .update(autoTopUp)
    .set({ noticeDueAt: retry })
    .where(
      and(
        eq(autoTopUp.source, billingSource()),
        lte(autoTopUp.noticeDueAt, sql`now()`),
        userId ? eq(autoTopUp.userId, userId) : undefined,
      ),
    )
    .returning();
  await each(off, async (row) => {
    const { offReason } = row;
    const sent =
      offReason === null ||
      !isWorthTelling(offReason) ||
      (await deliver(
        row.userId,
        `top-up-off-${row.id}-${row.switchedAt.getTime()}`,
        (person) =>
          autoTopUpOffTemplate({
            ...person,
            reason: offReason,
            url: billingUrl(),
          }),
      ));
    if (sent || givenUp(row.switchedAt)) {
      await db
        .update(autoTopUp)
        .set({ noticeDueAt: null })
        .where(
          and(
            eq(autoTopUp.id, row.id),
            // Not switched off again since (a Date holds milliseconds).
            sql`date_trunc('milliseconds', ${autoTopUp.switchedAt}) = ${row.switchedAt}`,
          ),
        );
    }
  });
}

const givenUp = (since: Date | null) =>
  since !== null && Date.now() - since.getTime() > TOP_UP_NOTICE_GIVE_UP_MS;

/** Put the choice in force on the saved card; false: there is none. */
async function turnOnWithSavedCard(
  userId: string,
  agreed: Pick<
    AutoTopUpRow,
    | "pack"
    | "priceCents"
    | "creditMicros"
    | "thresholdMicros"
    | "monthlyLimitCents"
  >,
): Promise<boolean> {
  const rows = await db
    .update(autoTopUp)
    .set({
      ...agreed,
      enabled: true,
      offReason: null,
      holdUntil: null,
      noticeDueAt: null,
      switchedAt: sql`now()`,
    })
    .where(and(mine(userId), isNotNull(autoTopUp.customerId)))
    .returning({ id: autoTopUp.id });
  return rows.length > 0;
}

/**
 * Turn it on, or change it. With a saved card it is in force at once;
 * without one the user buys the first pack at a checkout that saves it
 * (`url`), and what they chose waits on that order until it is paid.
 * `newCard`: go to the checkout anyway, to charge another card from now on.
 */
export async function setAutoTopUp(
  account: { id: string; email: string },
  choice: AutoTopUpChoice,
  { newCard = false }: { newCard?: boolean } = {},
): Promise<{ on: true } | { url: string }> {
  if (!(autoTopUpEnabled() && isAllowedChoice(choice))) {
    throw new BillingRefusal("autoTopUpUnavailable");
  }
  const refusal = packRefusal(await findLiveSubscription(account.id));
  if (refusal) {
    throw new BillingRefusal(refusal);
  }
  const { credits, priceCents } = CREDIT_PACKS[choice.pack];
  const creditMicros = credits * MICRO_CREDITS_PER_CREDIT;
  const thresholdMicros = choice.threshold * MICRO_CREDITS_PER_CREDIT;
  const saved = { pack: choice.pack, priceCents, creditMicros };
  const on =
    !newCard &&
    (await turnOnWithSavedCard(account.id, {
      ...saved,
      thresholdMicros,
      monthlyLimitCents: choice.monthlyLimitCents,
    }));
  if (on) {
    nudgeAutoTopUp(account.id);
    return { on: true };
  }
  const checkout = await getBackend().createCheckout({
    productId: await autoPackProductIdFor(choice.pack),
    userId: account.id,
    customerEmail: account.email,
    successUrl: `${appOrigin()}/settings/billing?purchase=credits`,
  });
  const url = providerLink(checkout.url);
  // Not optional, unlike a plain pack's: without the row the payment would
  // grant the credits and leave this off.
  await db.transaction(async (tx) => {
    await lockUser(tx, account.id);
    const [owner] = await tx
      .select({ email: user.email })
      .from(user)
      .where(eq(user.id, account.id));
    if (owner?.email !== account.email) {
      // Changed while the checkout was made: it is the old address's
      // customer who would be charged (`leaveAddress`).
      throw new BillingRefusal("autoTopUpUnavailable");
    }
    await tx.insert(creditPackOrder).values({
      userId: account.id,
      source: billingSource(),
      checkoutId: checkout.id,
      pack: choice.pack,
      creditMicros,
      topUpThresholdMicros: thresholdMicros,
      topUpMonthlyLimitCents: choice.monthlyLimitCents,
      nextCheckAt: msFromNow(PACK_CHECK_DELAYS_MS[0] ?? 0),
    });
  });
  await unwatchOldCheckouts(account.id);
  return { url };
}

/**
 * Turn it off, now: nothing new is bought from here on. Works whatever
 * else is wrong (no plan, the feature switched off). A charge the bank is
 * already working on cannot be called back; its credits are still granted.
 */
export async function turnOffAutoTopUp(userId: string): Promise<void> {
  await db.transaction(async (tx) => {
    if (await lockUser(tx, userId)) {
      await switchOff(tx, userId, "user");
    }
  });
}

/** What the billing page shows; null when it is not offered. */
export async function getAutoTopUpView(
  userId: string,
): Promise<AutoTopUpView | null> {
  const [row] = await db.select().from(autoTopUp).where(mine(userId));
  // Whoever has it on sees it, to turn it off, whether it is offered or not.
  if (!(autoTopUpEnabled() || row?.enabled)) {
    return null;
  }
  if (!row) {
    return {
      on: false,
      choice: null,
      hasCard: false,
      offReason: null,
      waiting: null,
      canChange: true,
    };
  }
  const pack = currentPackId(row.pack);
  return {
    on: row.enabled,
    choice: pack && {
      pack,
      threshold: row.thresholdMicros / MICRO_CREDITS_PER_CREDIT,
      monthlyLimitCents: row.monthlyLimitCents,
    },
    hasCard: row.customerId !== null,
    offReason: row.offReason,
    waiting: row.enabled ? await waitingFor(row) : null,
    canChange: autoTopUpEnabled(),
  };
}

/** Why it would not buy right now although it is on; null: it would. */
async function waitingFor(
  row: AutoTopUpRow,
): Promise<AutoTopUpView["waiting"]> {
  const buying =
    autoTopUpEnabled() && (await planStanding(db, row.userId)) === "yes";
  if (!buying) {
    return "hold";
  }
  const spent = await spentThisMonth(db, row.userId);
  return spent + expectedFor(row) > row.monthlyLimitCents ? "limit" : null;
}
