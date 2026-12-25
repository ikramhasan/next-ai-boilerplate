"use server";

import { z } from "zod";
import { track } from "@/lib/analytics/server";
import { ActionError, type ActionResult, runAction } from "@/lib/auth/action";
import { log } from "@/lib/log";
import { TOP_UP_LIMITS, TOP_UP_THRESHOLDS } from "./auto-top-up";
import { setAutoTopUp, turnOffAutoTopUp } from "./auto-top-up-store";
import { billingEnabled, billingMocked } from "./config";
import {
  BillingCatalogueError,
  BillingRefusal,
  BillingUpstreamError,
} from "./errors";
import {
  AUTO_TOP_UP_RATE_LIMIT,
  BILLING_CHANGE_RATE_LIMIT,
  BILLING_READ_RATE_LIMIT,
  CHECKOUT_RATE_LIMIT,
  PACK_CHECKOUT_RATE_LIMIT,
} from "./limits";
import {
  cancelPlan,
  changePlan,
  confirmCheckout,
  keepCurrentPlan,
  portalUrl,
  resumePlan,
  startCheckout,
} from "./manage";
import { payMockCheckout } from "./mock-controls";
import { PACK_IDS } from "./packs";
import { confirmPackCheckout, startPackCheckout } from "./packs-store";
import { BILLING_INTERVALS, externalIdOf, PLAN_IDS } from "./plans";

/*
 * Server actions of the billing page. Each one re-checks the session and
 * the origin (`runAction`), validates its input with zod and acts only for
 * the session's user. The client names a plan, never a subscription, a
 * customer or a product; where the browser goes next (the checkout, the
 * portal) is a link the server made and checked.
 */

/**
 * Run `work`, turning the billing library's failures into the words a
 * user gets: a refusal says what is in the way, a provider failure only
 * that it did not work (the details are in the server log).
 */
async function answer<T>(work: () => Promise<T>): Promise<T> {
  if (!billingEnabled()) {
    throw new ActionError(404, "settings.billing.errors.unavailable");
  }
  try {
    return await work();
  } catch (error) {
    if (error instanceof BillingRefusal) {
      throw new ActionError(400, `settings.billing.errors.${error.code}`);
    }
    if (
      error instanceof BillingUpstreamError ||
      error instanceof BillingCatalogueError
    ) {
      log.error("[billing] the provider call failed", error);
      throw new ActionError(400, "settings.billing.errors.provider");
    }
    throw error;
  }
}

const choiceSchema = z.object({
  // Not values anyone can type: an invalid one gets the generic form error.
  plan: z.enum(PLAN_IDS),
  interval: z.enum(BILLING_INTERVALS),
});

/** A checkout for the plan; the browser goes to `url`. */
export async function startCheckoutAction(
  input: unknown,
): Promise<ActionResult<{ url: string }>> {
  return runAction(
    choiceSchema,
    input,
    (choice, user) =>
      answer(async () => {
        const url = await startCheckout(
          { id: user.id, email: user.email },
          choice,
        );
        track(user.id, "checkout_started", {
          kind: "plan",
          product: externalIdOf(choice),
        });
        return { url };
      }),
    { rateLimit: { name: "billing-checkout", ...CHECKOUT_RATE_LIMIT } },
  );
}

// The provider's ids are `ch_…` (the mock's `mock_ch_…`): nothing else
// reaches the provider's URL or a log line.
const confirmSchema = z.object({
  checkoutId: z.string().regex(/^[A-Za-z0-9_-]{1,200}$/),
});

/**
 * Back from the checkout: `active` once the subscription is written,
 * `pending` while the payment is not through yet (or the checkout is not
 * this user's, which looks the same).
 */
export async function confirmCheckoutAction(
  input: unknown,
): Promise<ActionResult<{ state: "active" | "pending" }>> {
  return runAction(
    confirmSchema,
    input,
    ({ checkoutId }, user) =>
      answer(async () => ({
        state: await confirmCheckout(user.id, checkoutId),
      })),
    { rateLimit: { name: "billing-confirm", ...BILLING_READ_RATE_LIMIT } },
  );
}

/**
 * Move to another plan: `changed` (an upgrade, charged now), `scheduled`
 * (takes effect when the paid period ends) or `unchanged`.
 */
export async function changePlanAction(
  input: unknown,
): Promise<ActionResult<{ result: "changed" | "scheduled" | "unchanged" }>> {
  return runAction(
    choiceSchema,
    input,
    (choice, user) =>
      answer(async () => ({ result: await changePlan(user.id, choice) })),
    { rateLimit: { name: "billing-change", ...BILLING_CHANGE_RATE_LIMIT } },
  );
}

const packSchema = z.object({ pack: z.enum(PACK_IDS) });

/** A checkout for a credit pack (subscribers only); the browser goes to `url`. */
export async function startPackCheckoutAction(
  input: unknown,
): Promise<ActionResult<{ url: string }>> {
  return runAction(
    packSchema,
    input,
    ({ pack }, user) =>
      answer(async () => {
        const url = await startPackCheckout(
          { id: user.id, email: user.email },
          pack,
        );
        track(user.id, "checkout_started", {
          kind: "credit_pack",
          product: pack,
        });
        return { url };
      }),
    {
      rateLimit: { name: "billing-pack-checkout", ...PACK_CHECKOUT_RATE_LIMIT },
    },
  );
}

/**
 * Back from a pack's checkout: `added` once its credits are in the
 * ledger, `done` for a pack paid long ago (the return URL opened again),
 * `pending` while the payment is not through yet (or the checkout is not
 * this user's, which looks the same).
 */
export async function confirmPackCheckoutAction(
  input: unknown,
): Promise<
  ActionResult<
    | { state: "added"; credits: number }
    | { state: "done" }
    | { state: "pending" }
  >
> {
  return runAction(
    confirmSchema,
    input,
    ({ checkoutId }, user) =>
      answer(() => confirmPackCheckout(user.id, checkoutId)),
    { rateLimit: { name: "billing-confirm", ...BILLING_READ_RATE_LIMIT } },
  );
}

const autoTopUpSchema = z.object({
  pack: z.enum(PACK_IDS),
  threshold: z.literal(TOP_UP_THRESHOLDS),
  monthlyLimitCents: z.literal(TOP_UP_LIMITS),
  /** Go to the checkout to save another card, though one is saved. */
  newCard: z.boolean().default(false),
});

/**
 * Turn auto top-up on, or change it: in force at once with a saved card,
 * else the browser goes to `url` to buy the first pack, which saves it.
 */
export async function setAutoTopUpAction(
  input: unknown,
): Promise<ActionResult<{ url: string | null }>> {
  return runAction(
    autoTopUpSchema,
    input,
    ({ newCard, ...choice }, user) =>
      answer(async () => {
        const result = await setAutoTopUp(
          { id: user.id, email: user.email },
          choice,
          { newCard },
        );
        if ("on" in result) {
          return { url: null };
        }
        track(user.id, "checkout_started", {
          kind: "credit_pack",
          product: choice.pack,
        });
        return result;
      }),
    { rateLimit: { name: "billing-auto-top-up", ...AUTO_TOP_UP_RATE_LIMIT } },
  );
}

const nothing = z.undefined();

/** Turn auto top-up off. Never rate limited: it must always work. */
export async function turnOffAutoTopUpAction(): Promise<ActionResult> {
  return runAction(nothing, undefined, async (_, user) => {
    await turnOffAutoTopUp(user.id);
    return null;
  });
}

/** Drop a change that was waiting for the period's end. */
export async function keepCurrentPlanAction(): Promise<ActionResult> {
  return runAction(
    nothing,
    undefined,
    (_, user) =>
      answer(async () => {
        await keepCurrentPlan(user.id);
        return null;
      }),
    { rateLimit: { name: "billing-change", ...BILLING_CHANGE_RATE_LIMIT } },
  );
}

/** End the plan when its paid period ends. */
export async function cancelPlanAction(): Promise<ActionResult> {
  return runAction(
    nothing,
    undefined,
    (_, user) =>
      answer(async () => {
        await cancelPlan(user.id);
        return null;
      }),
    { rateLimit: { name: "billing-change", ...BILLING_CHANGE_RATE_LIMIT } },
  );
}

/** Take back a cancellation that has not taken effect yet. */
export async function resumePlanAction(): Promise<ActionResult> {
  return runAction(
    nothing,
    undefined,
    (_, user) =>
      answer(async () => {
        await resumePlan(user.id);
        return null;
      }),
    { rateLimit: { name: "billing-change", ...BILLING_CHANGE_RATE_LIMIT } },
  );
}

/** A link to the provider's portal (card, invoices), made for this click. */
export async function openPortalAction(): Promise<
  ActionResult<{ url: string }>
> {
  return runAction(
    nothing,
    undefined,
    (_, user) => answer(async () => ({ url: await portalUrl(user.id) })),
    { rateLimit: { name: "billing-portal", ...BILLING_READ_RATE_LIMIT } },
  );
}

/**
 * Test scaffolding: pay a checkout of the mock provider. Does not exist
 * unless CREEM_MOCK=true.
 */
export async function payMockCheckoutAction(
  input: unknown,
): Promise<ActionResult<{ url: string }>> {
  return runAction(confirmSchema, input, async ({ checkoutId }, user) => {
    if (!billingMocked()) {
      throw new ActionError(404, "settings.billing.errors.unavailable");
    }
    const url = await payMockCheckout(user.id, checkoutId);
    if (!url) {
      throw new ActionError(404, "settings.billing.errors.unavailable");
    }
    return { url };
  });
}
