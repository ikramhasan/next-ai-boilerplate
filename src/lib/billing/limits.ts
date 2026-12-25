/*
 * Every limit and timing of billing, in one place. Client-safe.
 */

const SECOND = 1000;
const MINUTE = 60 * SECOND;
const HOUR = 60 * MINUTE;
const DAY = 24 * HOUR;

/** Creem's REST origins. The key's prefix picks one (`config.ts`). */
export const CREEM_LIVE_BASE_URL = "https://api.creem.io";
export const CREEM_TEST_BASE_URL = "https://test-api.creem.io";
/** A test-mode key starts with this. */
export const CREEM_TEST_KEY_PREFIX = "creem_test_";

/**
 * One request to Creem. Its webhook delivery waits 15 s for our answer, so
 * a fetch made while answering one must be well under that.
 */
export const CREEM_REQUEST_TIMEOUT_MS = 8 * SECOND;
/** Retries of reads on 429, 5xx and connection errors. Writes never retry. */
export const CREEM_READ_RETRIES = 1;

/** Hosts a checkout or portal link may point at. */
export const CREEM_LINK_HOSTS: readonly string[] = [
  "creem.io",
  "www.creem.io",
  "checkout.creem.io",
];

/** Largest webhook body read (Creem's are a few kilobytes). */
export const WEBHOOK_MAX_BODY_BYTES = 256 * 1024;
/**
 * How long the webhook route works on an event before answering. The event
 * is already stored by then; what is left is picked up by the scheduler.
 */
export const WEBHOOK_INLINE_BUDGET_MS = 9 * SECOND;

/** A stored event is tried this many times, then marked `failed`. */
export const EVENT_MAX_ATTEMPTS = 8;
/** Wait before attempt n + 1 (the last value repeats). */
export const EVENT_RETRY_DELAYS_MS: readonly number[] = [
  MINUTE,
  5 * MINUTE,
  30 * MINUTE,
  2 * HOUR,
  6 * HOUR,
];
/** Stored events tried per scheduler run. */
export const EVENT_BATCH_SIZE = 50;
/** Settled events are deleted after this long. */
export const EVENT_RETENTION_MS = 90 * DAY;

/** Users whose credits are settled per scheduler run. */
export const ALLOWANCE_BATCH_SIZE = 200;
/**
 * How long the last month of a period that should renew keeps its credits
 * after the period's end, waiting for the renewal to be heard of. Without
 * it a subscriber would have no credits for the seconds between the
 * period's end and the renewal's webhook.
 */
export const RENEWAL_GRACE_MS = HOUR;

/**
 * A change waiting for the period's end (a lower plan, yearly → monthly)
 * is sent to Creem inside this window before the period ends, so the
 * renewal already bills the new plan. Not later than the safety margin:
 * Creem charges the renewal at the period's end, and a change that lands
 * after it would restart the period and charge again.
 */
export const PENDING_CHANGE_LEAD_MS = HOUR;
export const PENDING_CHANGE_SAFETY_MS = 5 * MINUTE;

/**
 * A subscription whose paid period has ended and whose renewal (or end)
 * we have not heard of is asked about this often, so a lost webhook is
 * made good well inside `RENEWAL_GRACE_MS` instead of at the daily sweep.
 */
export const OVERDUE_SYNC_EVERY_MS = 10 * MINUTE;
/** Such subscriptions asked about per scheduler run. */
export const OVERDUE_BATCH_SIZE = 50;

/** Subscriptions per page of the daily sweep (Creem's search). */
export const SWEEP_PAGE_SIZE = 50;
/** A sweep longer than this many pages stops (and says so). */
export const SWEEP_MAX_PAGES = 2000;
/** Known subscriptions the sweep did not see, fetched one by one. */
export const SWEEP_MAX_SINGLE_FETCHES = 500;

/** How long a product id looked up at Creem is trusted. */
export const PRODUCT_CACHE_MS = 10 * MINUTE;

/** Per-user rate limits of the billing actions (`actions.ts`). */
export const CHECKOUT_RATE_LIMIT = { window: 60, max: 6 } as const;
export const BILLING_CHANGE_RATE_LIMIT = { window: 60, max: 10 } as const;
export const BILLING_READ_RATE_LIMIT = { window: 60, max: 30 } as const;

/**
 * A credit pack checkout is asked about this long after it was made (a
 * payment whose webhook was lost and whose buyer never came back), then
 * left as `abandoned`. A payment heard of later still grants.
 */
export const PACK_CHECKOUT_WATCH_MS = DAY;
/** Wait before the scheduler's next question about it (the last repeats). */
export const PACK_CHECK_DELAYS_MS: readonly number[] = [
  MINUTE,
  2 * MINUTE,
  5 * MINUTE,
  15 * MINUTE,
  HOUR,
  3 * HOUR,
];
/** Open pack checkouts asked about per scheduler run. */
export const PACK_CHECK_BATCH_SIZE = 50;
/**
 * Open pack checkouts the scheduler watches per user: starting another
 * stops watching the oldest (a webhook or the buyer's return still grants
 * it), so nobody can fill the watch with checkouts they never pay.
 */
export const PACK_CHECKOUTS_WATCHED_PER_USER = 3;
/**
 * The return page says "credits added" only for a pack paid this
 * recently (and not refunded): reopening an old return URL says nothing.
 */
export const PACK_RETURN_FRESH_MS = 30 * MINUTE;
/**
 * Paid packs whose payment the daily sweep reads again, so a refund whose
 * webhook was lost still takes the credits back. Refunds come within
 * weeks; disputes can take months. The sweep reads the least recently
 * checked first, `PACK_REFUND_SWEEP_BATCH` a page, up to
 * `PACK_REFUND_SWEEP_MAX` a day (beyond that the rest wait a day).
 */
export const PACK_REFUND_WATCH_MS = 180 * DAY;
export const PACK_REFUND_SWEEP_BATCH = 200;
export const PACK_REFUND_SWEEP_MAX = 5000;
/** Per-user rate limit of starting a credit pack checkout. */
export const PACK_CHECKOUT_RATE_LIMIT = { window: 60, max: 6 } as const;

/**
 * Charging a saved card waits for the bank, so it is given longer than
 * other requests. Never made while anyone waits for the answer.
 */
export const CREEM_CHARGE_TIMEOUT_MS = 30 * SECOND;
/**
 * Before an open automatic purchase is first asked about again: longer than the
 * request itself, so two servers never send it at the same time.
 */
export const TOP_UP_CHECK_DELAY_MS = 2 * MINUTE;
/**
 * A charge the provider never answered is sent again with its key for this
 * long. Providers keep such keys for a day at least; past that, the same
 * key might charge again, so it is left as `unknown`.
 */
export const TOP_UP_RESEND_MS = 23 * HOUR;
/** The same for one whose card or pack the user has changed: never sent again. */
export const TOP_UP_REPLACED_MS = HOUR;
/** How far the provider's clock may be behind ours when payments are looked up. */
export const TOP_UP_CLOCK_SKEW_MS = 5 * MINUTE;
/** A charge the provider is still working on is followed for this long. */
export const TOP_UP_FOLLOW_MS = 7 * DAY;
/** After finding the month's limit reached (or the plan ending). */
export const TOP_UP_LOOK_AGAIN_MS = 10 * MINUTE;
/** Users looked at, and charges asked about, per scheduler run. */
export const TOP_UP_BATCH_SIZE = 50;
/** At the same time: each may wait for a bank. */
export const TOP_UP_CONCURRENCY = 5;
/** An email that could not be sent is tried again after this, for a while. */
export const TOP_UP_NOTICE_RETRY_MS = 10 * MINUTE;
export const TOP_UP_NOTICE_GIVE_UP_MS = 2 * DAY;
/** Per-user rate limit of turning auto top-up on or changing it. */
export const AUTO_TOP_UP_RATE_LIMIT = { window: 60, max: 6 } as const;
