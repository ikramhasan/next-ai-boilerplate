import "server-only";
import { createHash } from "node:crypto";
import { sql } from "drizzle-orm";
import { db } from "@/db/client";

export type RateLimitRule = {
  /** Window length in seconds. */
  window: number;
  /** Requests allowed per window. */
  max: number;
};

export type RateLimitResult = {
  allowed: boolean;
  /** Seconds until the window resets (0 when allowed). */
  retryAfter: number;
};

/**
 * Count one request against `key` and say whether it is within `rule`, in a
 * single atomic statement (no read-then-write race between concurrent
 * requests). Stored in the same `rate_limit` table as Better Auth's own
 * counters; app keys start with `app:` so they never collide with Better
 * Auth's `ip|path` keys.
 *
 * Fixed window: the first request opens a window of `rule.window` seconds;
 * the count resets once it has passed.
 *
 * `cost` (a positive integer, default 1) is how many units this request
 * uses at once, e.g. one per email a request sends. Like a single request,
 * a refused one still counts.
 *
 * `executor` runs the statement: pass a transaction to count inside it
 * (the count then rolls back with it, and the caller needs no second
 * connection while it holds the transaction's).
 */
export async function consumeRateLimit(
  key: string,
  rule: RateLimitRule,
  cost = 1,
  executor: Pick<typeof db, "execute"> = db,
): Promise<RateLimitResult> {
  if (!(Number.isSafeInteger(cost) && cost >= 1)) {
    throw new RangeError("Rate limit cost must be a positive integer.");
  }
  const now = Date.now();
  const windowMs = rule.window * 1000;
  const fullKey = `app:${key}`;
  const result = await executor.execute<{
    count: number;
    last_request: string;
  }>(sql`
    insert into rate_limit (key, count, last_request)
    values (${fullKey}, ${cost}, ${now})
    on conflict (key) do update set
      count = case
        when rate_limit.last_request <= ${now - windowMs} then ${cost}
        else rate_limit.count + ${cost}
      end,
      last_request = case
        when rate_limit.last_request <= ${now - windowMs} then ${now}
        else rate_limit.last_request
      end
    returning count, last_request
  `);
  const row = result.rows[0];
  if (!row) {
    return { allowed: true, retryAfter: 0 };
  }
  if (row.count <= rule.max) {
    return { allowed: true, retryAfter: 0 };
  }
  const windowStart = Number(row.last_request);
  return {
    allowed: false,
    retryAfter: Math.max(1, Math.ceil((windowStart + windowMs - now) / 1000)),
  };
}

/** A stable, non-reversible rate-limit key part for an email address. */
export function emailKey(email: string): string {
  return createHash("sha256")
    .update(email.trim().toLowerCase())
    .digest("base64url")
    .slice(0, 32);
}
