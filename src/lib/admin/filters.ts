import { z } from "zod";
import {
  DEFAULT_USAGE_RANGE,
  parseUsageRange,
  type UsageRange,
} from "@/components/usage/usage-range";

/*
 * The admin pages' URL search params, parsed in one place. Pure: safe in
 * server and client code (the UI builds its links from the same schema).
 *
 * Parsing is forgiving: a value that does not validate is dropped (the
 * filter is off, or the default applies) instead of failing the page, so
 * a hand-edited URL never errors. Nothing here is trusted further than
 * that: every value ends up as a bound SQL parameter.
 */

/** What Next.js gives a page (`await searchParams`) or a `URLSearchParams`. */
export type SearchParamsInput =
  | URLSearchParams
  | Record<string, string | string[] | undefined>;

function toRecord(input: SearchParamsInput): Record<string, string> {
  const record: Record<string, string> = {};
  if (input instanceof URLSearchParams) {
    for (const [key, value] of input) {
      record[key] ??= value;
    }
    return record;
  }
  for (const [key, value] of Object.entries(input)) {
    const first = Array.isArray(value) ? value[0] : value;
    if (typeof first === "string") {
      record[key] = first;
    }
  }
  return record;
}

/** `YYYY-MM-DD`, a real calendar day, read as UTC. */
const day = z
  .string()
  .regex(/^\d{4}-\d{2}-\d{2}$/)
  .refine((value) => {
    const date = new Date(`${value}T00:00:00Z`);
    return (
      !Number.isNaN(date.getTime()) && date.toISOString().slice(0, 10) === value
    );
  });

const flag = z.enum(["1", "true", "yes", "on"]).transform(() => true as const);

/** Dollars as typed (`12.5`), to integer nano-dollars. */
const usd = z
  .string()
  .regex(/^\d{1,6}(\.\d{1,9})?$/)
  .transform((value) => {
    const [whole = "0", fraction = ""] = value.split(".");
    return Number(whole) * 1e9 + Number(fraction.padEnd(9, "0"));
  });

function optional<T extends z.ZodType>(schema: T) {
  return schema.optional().catch(undefined);
}

export const ADMIN_USER_SORTS = [
  "joined",
  "lastActive",
  "name",
  "email",
  "spend",
  "tokens",
  "turns",
] as const;
export type AdminUserSort = (typeof ADMIN_USER_SORTS)[number];

export const SPEND_PERIODS = ["today", "7d", "30d", "all"] as const;
export type SpendPeriod = (typeof SPEND_PERIODS)[number];

export const MAX_PAGE_SIZE = 100;
export const DEFAULT_PAGE_SIZE = 25;

const page = z.coerce.number().int().min(1).max(100_000).catch(1);
const pageSize = z.coerce
  .number()
  .int()
  .min(1)
  .transform((value) => Math.min(value, MAX_PAGE_SIZE))
  .catch(DEFAULT_PAGE_SIZE);

/**
 * The users list: `?q=&status=&role=&twoFactor=&joinedFrom=&joinedTo=
 * &activeFrom=&activeTo=&neverActive=1&period=&spendMin=&spendMax=
 * &customLimit=1&sort=&dir=&page=&pageSize=`. Days are UTC and inclusive;
 * `spendMin`/`spendMax` are dollars over `period`.
 */
export const adminUserFiltersSchema = z.object({
  /** Name or email contains (case-insensitive, taken literally). */
  q: optional(
    z
      .string()
      .trim()
      .min(1)
      .transform((value) => value.slice(0, 200)),
  ),
  status: optional(z.enum(["active", "banned", "unverified"])),
  role: optional(z.enum(["admin", "user"])),
  twoFactor: optional(z.enum(["on", "off"])),
  joinedFrom: optional(day),
  joinedTo: optional(day),
  activeFrom: optional(day),
  activeTo: optional(day),
  neverActive: optional(flag),
  /** The window for turns, tokens, spend and the spend filters. */
  period: z.enum(SPEND_PERIODS).catch("30d"),
  spendMin: optional(usd),
  spendMax: optional(usd),
  customLimit: optional(flag),
  sort: z.enum(ADMIN_USER_SORTS).catch("joined"),
  dir: z.enum(["asc", "desc"]).catch("desc"),
  page,
  pageSize,
});

export type AdminUserFilters = z.infer<typeof adminUserFiltersSchema>;

/** The users list filters from a page's `searchParams`. Never throws. */
export function parseAdminUserFilters(
  input: SearchParamsInput,
): AdminUserFilters {
  return adminUserFiltersSchema.parse(toRecord(input));
}

/** The audit log: `?action=&actor=&target=&from=&to=&page=&pageSize=`. */
export const adminEventFiltersSchema = z.object({
  action: optional(z.string().regex(/^[a-z][a-z0-9_.]{0,63}$/)),
  /** An admin's user id, or `cli`. */
  actor: optional(z.union([z.uuid(), z.literal("cli")])),
  target: optional(z.uuid()),
  from: optional(day),
  to: optional(day),
  page,
  pageSize,
});

export type AdminEventFilters = z.infer<typeof adminEventFiltersSchema>;

export function parseAdminEventFilters(
  input: SearchParamsInput,
): AdminEventFilters {
  return adminEventFiltersSchema.parse(toRecord(input));
}

/** One user's page: `?range=` for usage, `?runs=` and `?events=` pages. */
export interface AdminUserDetailOptions {
  range: UsageRange;
  runsPage: number;
  eventsPage: number;
}

export function parseAdminUserDetail(
  input: SearchParamsInput,
): AdminUserDetailOptions {
  const record = toRecord(input);
  return {
    range: parseUsageRange(record.range),
    runsPage: page.parse(record.runs),
    eventsPage: page.parse(record.events),
  };
}

/** `?range=` of the overview and usage pages (7d / 30d / 90d). */
export function parseAdminRange(input: SearchParamsInput): UsageRange {
  return parseUsageRange(toRecord(input).range ?? DEFAULT_USAGE_RANGE);
}

/** Inclusive UTC days to `[from, to)` bounds; either may be open. */
export function dayBounds(
  from: string | undefined,
  to: string | undefined,
): { from: Date | null; to: Date | null } {
  return {
    from: from ? new Date(`${from}T00:00:00Z`) : null,
    to: to
      ? new Date(new Date(`${to}T00:00:00Z`).getTime() + 24 * 60 * 60 * 1000)
      : null,
  };
}

/** `%`, `_` and `\` taken literally in an `ILIKE ... ESCAPE '\'` pattern. */
export function escapeLike(value: string): string {
  return value.replace(/[\\%_]/g, (char) => `\\${char}`);
}
