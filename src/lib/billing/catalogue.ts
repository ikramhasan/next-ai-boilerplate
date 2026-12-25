import { expectedPackProduct, type PackId } from "./packs.ts";
import {
  type BillingInterval,
  externalIdOf,
  PLAN_CURRENCY,
  PLANS,
  type PlanChoice,
} from "./plans.ts";

/*
 * What each plan's product must look like at the provider. Pure: the
 * provisioning script creates products from it (`scripts/billing.mts`) and
 * the app checks a product against it before selling on it (`products.ts`).
 */

const BILLING_PERIOD: Record<BillingInterval, string> = {
  month: "every-month",
  year: "every-year",
};

const PERIOD_LABEL: Record<BillingInterval, string> = {
  month: "monthly",
  year: "yearly",
};

/** The product a plan is sold as, in Creem's field names. */
export function expectedProduct(choice: PlanChoice) {
  const plan = PLANS[choice.plan];
  return {
    external_id: externalIdOf(choice),
    // Shown on the checkout page and the receipt.
    name: `${plan.name} (${PERIOD_LABEL[choice.interval]})`,
    description: `${plan.creditsPerMonth.toLocaleString("en-US")} credits a month.`,
    price: plan.priceCents[choice.interval],
    currency: PLAN_CURRENCY,
    billing_type: "recurring",
    billing_period: BILLING_PERIOD[choice.interval],
    // Tax is added to the listed price at checkout.
    tax_mode: "exclusive",
    tax_category: "saas",
  } as const;
}

interface StoreProduct {
  price: number;
  currency: string;
  billing_type: string;
  billing_period: string;
  status?: string | undefined;
  top_ups_enabled?: boolean | undefined;
}

interface ExpectedProduct {
  price: number;
  currency: string;
  billing_type: string;
  billing_period: string;
}

function mismatches(product: StoreProduct, expected: ExpectedProduct) {
  const problems: string[] = [];
  if (product.price !== expected.price) {
    problems.push(`price is ${product.price}, expected ${expected.price}`);
  }
  if (product.currency !== expected.currency) {
    problems.push(
      `currency is ${product.currency}, expected ${expected.currency}`,
    );
  }
  if (product.billing_type !== expected.billing_type) {
    problems.push(
      `billing type is ${product.billing_type}, expected ${expected.billing_type}`,
    );
  }
  if (product.billing_period !== expected.billing_period) {
    problems.push(
      `billing period is ${product.billing_period}, expected ${expected.billing_period}`,
    );
  }
  if (product.status !== undefined && product.status !== "active") {
    problems.push(`status is ${product.status}, not active`);
  }
  return problems;
}

/**
 * Why a store's product cannot be sold as `choice`; empty when it can.
 * A product at another price is never sold: the page would show one
 * amount and the checkout charge another.
 */
export function productProblems(
  product: StoreProduct,
  choice: PlanChoice,
): string[] {
  return mismatches(product, expectedProduct(choice));
}

/** The same check for a credit pack's product. */
export function packProductProblems(
  product: StoreProduct,
  pack: PackId,
): string[] {
  return mismatches(product, expectedPackProduct(pack));
}

/** And for a pack's auto top-up product, which must save the card. */
export function autoPackProductProblems(
  product: StoreProduct,
  pack: PackId,
): string[] {
  const problems = mismatches(product, expectedPackProduct(pack));
  // The provider may leave the field out: only a plain "no" is a problem.
  if (product.top_ups_enabled === false) {
    problems.push("Auto top-ups is off");
  }
  return problems;
}
