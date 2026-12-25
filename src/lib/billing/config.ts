import "server-only";
import { env } from "@/env";
import { CREEM_TEST_KEY_PREFIX } from "./limits";
import type { BillingSource } from "./types";

/*
 * Whether paid plans exist in this deployment. Read per call, never at
 * module load (AGENTS.md: `next build` loads modules without secrets).
 */

/** The feature is on: a Creem key is set or the mock is on. */
export function billingEnabled(): boolean {
  return billingMocked() || env.CREEM_API_KEY !== undefined;
}

/** Calls go to the in-process fake (`mock-backend.ts`), key or not. */
export function billingMocked(): boolean {
  return env.CREEM_MOCK;
}

/**
 * Whose rows this process reads and writes (`source` on every billing
 * table): the test store's never stand in for the live one's, nor the
 * mock's for either.
 */
export function billingSource(): BillingSource {
  if (billingMocked()) {
    return "mock";
  }
  return env.CREEM_API_KEY?.startsWith(CREEM_TEST_KEY_PREFIX) ? "test" : "live";
}

/** What the mock signs its webhooks with. Not a secret: it guards nothing. */
const MOCK_WEBHOOK_SECRET = "whsec_mock_billing";

/** The secret deliveries are verified with; undefined when billing is off. */
export function webhookSecret(): string | undefined {
  return billingMocked() ? MOCK_WEBHOOK_SECRET : env.CREEM_WEBHOOK_SECRET;
}

/**
 * Whether auto top-up is offered and runs. The provider enables charging a
 * saved card per store, on request, and there is no way to ask it: the
 * operator says so (`CREEM_AUTO_TOP_UP`).
 */
export function autoTopUpEnabled(): boolean {
  return billingMocked() || (billingEnabled() && env.CREEM_AUTO_TOP_UP);
}
