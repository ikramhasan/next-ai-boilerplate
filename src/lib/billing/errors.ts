/*
 * The typed failures of the billing library. Callers branch on the class
 * (and `retryable`, `status`, `code`); messages are English for the logs
 * and never carry the API key. They are never shown to users: the actions
 * answer with message keys (`billing.errors.*`).
 */

/** Billing is off: no Creem key and no mock. */
export class BillingUnavailableError extends Error {
  override name = "BillingUnavailableError";
  constructor(message = "Billing is not configured.") {
    super(message);
  }
}

/**
 * Creem failed or answered something we cannot use. `retryable` is true
 * for network errors, timeouts, 429 and 5xx; `status` is the HTTP status
 * when there was a response, `code` Creem's own error code when it sent
 * one (`subscription_not_active`).
 */
export class BillingUpstreamError extends Error {
  override name = "BillingUpstreamError";
  readonly retryable: boolean;
  readonly status?: number;
  readonly code?: string;
  constructor(
    message: string,
    options: {
      retryable: boolean;
      status?: number;
      code?: string;
      cause?: unknown;
    },
  ) {
    super(message, { cause: options.cause });
    this.retryable = options.retryable;
    if (options.status !== undefined) {
      this.status = options.status;
    }
    if (options.code !== undefined) {
      this.code = options.code;
    }
  }
}

/**
 * Something the user asked for that the state of their subscription does
 * not allow. `code` picks the words (`billing.errors.<code>`).
 */
export type BillingRefusalCode =
  /** They already have a plan: change it instead of buying another. */
  | "alreadySubscribed"
  /** They have no plan to change, cancel or resume. */
  | "noSubscription"
  /** The plan is ending: it must be resumed before it can be changed. */
  | "ending"
  /** The last payment failed: the card comes first. */
  | "paymentFailed"
  /** Nothing to resume. */
  | "notEnding"
  /** The plan is on hold: credits are sold to a running plan only. */
  | "planInactive"
  /** Auto top-up is not offered, or not with these settings. */
  | "autoTopUpUnavailable";

export class BillingRefusal extends Error {
  override name = "BillingRefusal";
  readonly code: BillingRefusalCode;
  constructor(code: BillingRefusalCode) {
    super(code);
    this.code = code;
  }
}

/**
 * The store does not match the plans in the code: a product is missing,
 * archived, or sold at another price or interval. Nothing is sold on a
 * product that does not match (`products.ts`).
 */
export class BillingCatalogueError extends Error {
  override name = "BillingCatalogueError";
}
