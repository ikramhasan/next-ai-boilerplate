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
  URLSearchParams | Record<string, string | string[] | undefined>;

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
 * &sort=&dir=&page=&pageSize=`. Days are UTC and inclusive;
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
  sort: z.enum(ADMIN_USER_SORTS).catch("joined"),
  dir: z.enum(["asc", "desc"]).catch("desc"),
  page,
  pageSize,
});

export type AdminUserFilters = z.infer<typeof adminUserFiltersSchema>;

/** A list's default order (the users page: newest first; usage: spend). */
export interface AdminUserSortDefault {
  sort: AdminUserSort;
  dir: "asc" | "desc";
}

export const DEFAULT_USER_SORT: AdminUserSortDefault = {
  sort: "joined",
  dir: "desc",
};

/**
 * The users list filters from a page's `searchParams`. Never throws. A
 * missing or invalid `sort` takes the page's default order.
 */
export function parseAdminUserFilters(
  input: SearchParamsInput,
  defaults: AdminUserSortDefault = DEFAULT_USER_SORT,
): AdminUserFilters {
  const record = toRecord(input);
  const sorted = ADMIN_USER_SORTS.some((sort) => sort === record.sort);
  return adminUserFiltersSchema.parse(
    sorted
      ? record
      : { ...record, sort: defaults.sort, dir: record.dir ?? defaults.dir },
  );
}

/** Nano-dollars back to the dollars a URL carries: `1500000000` → `1.5`. */
function usdParam(nanoUsd: number): string {
  const whole = Math.floor(nanoUsd / 1e9);
  const fraction = String(nanoUsd % 1e9)
    .padStart(9, "0")
    .replace(/0+$/, "");
  return fraction ? `${whole}.${fraction}` : String(whole);
}

/**
 * The URL query of a users list: the inverse of `parseAdminUserFilters`
 * (`parse(toParams(filters))` gives `filters` back). Values equal to the
 * defaults are left out, so a cleared list has a clean URL.
 */
export function adminUserFiltersToParams(
  filters: AdminUserFilters,
  defaults: AdminUserSortDefault = DEFAULT_USER_SORT,
): URLSearchParams {
  const params = new URLSearchParams();
  const set = (key: string, value: string | undefined) => {
    if (value !== undefined) {
      params.set(key, value);
    }
  };
  set("q", filters.q);
  set("status", filters.status);
  set("role", filters.role);
  set("twoFactor", filters.twoFactor);
  set("joinedFrom", filters.joinedFrom);
  set("joinedTo", filters.joinedTo);
  set("activeFrom", filters.activeFrom);
  set("activeTo", filters.activeTo);
  set("neverActive", filters.neverActive ? "1" : undefined);
  set("period", filters.period === "30d" ? undefined : filters.period);
  set(
    "spendMin",
    filters.spendMin === undefined ? undefined : usdParam(filters.spendMin),
  );
  set(
    "spendMax",
    filters.spendMax === undefined ? undefined : usdParam(filters.spendMax),
  );
  const defaultOrder =
    filters.sort === defaults.sort && filters.dir === defaults.dir;
  set("sort", defaultOrder ? undefined : filters.sort);
  set("dir", defaultOrder ? undefined : filters.dir);
  set("page", filters.page === 1 ? undefined : String(filters.page));
  set(
    "pageSize",
    filters.pageSize === DEFAULT_PAGE_SIZE
      ? undefined
      : String(filters.pageSize),
  );
  return params;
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

/** The audit log's URL query: the inverse of `parseAdminEventFilters`. */
export function adminEventFiltersToParams(
  filters: AdminEventFilters,
): URLSearchParams {
  const params = new URLSearchParams();
  for (const key of ["action", "actor", "target", "from", "to"] as const) {
    const value = filters[key];
    if (value !== undefined) {
      params.set(key, value);
    }
  }
  if (filters.page !== 1) {
    params.set("page", String(filters.page));
  }
  if (filters.pageSize !== DEFAULT_PAGE_SIZE) {
    params.set("pageSize", String(filters.pageSize));
  }
  return params;
}

/**
 * The feedback list (`/admin/feedback`): `?rating=up|down&note=1&q=&user=
 * &page=&pageSize=`. `q` matches the user's name or email; `user` is one
 * account's id.
 */
export const adminFeedbackFiltersSchema = z.object({
  rating: optional(z.enum(["up", "down"])),
  /** Only ratings that came with a note. */
  note: optional(flag),
  q: optional(
    z
      .string()
      .trim()
      .min(1)
      .transform((value) => value.slice(0, 200)),
  ),
  user: optional(z.uuid().transform((value) => value.toLowerCase())),
  page,
  pageSize,
});

export type AdminFeedbackFilters = z.infer<typeof adminFeedbackFiltersSchema>;

export function parseAdminFeedbackFilters(
  input: SearchParamsInput,
): AdminFeedbackFilters {
  return adminFeedbackFiltersSchema.parse(toRecord(input));
}

/** The feedback list's URL query: the inverse of `parseAdminFeedbackFilters`. */
export function adminFeedbackFiltersToParams(
  filters: AdminFeedbackFilters,
): URLSearchParams {
  const params = new URLSearchParams();
  if (filters.rating !== undefined) {
    params.set("rating", filters.rating);
  }
  if (filters.note) {
    params.set("note", "1");
  }
  if (filters.q !== undefined) {
    params.set("q", filters.q);
  }
  if (filters.user !== undefined) {
    params.set("user", filters.user);
  }
  if (filters.page !== 1) {
    params.set("page", String(filters.page));
  }
  if (filters.pageSize !== DEFAULT_PAGE_SIZE) {
    params.set("pageSize", String(filters.pageSize));
  }
  return params;
}

/**
 * The referral list (`/admin/referrals`): `?status=joined|held|review|
 * rewarded|void&page=&pageSize=`, beside the figures' own range keys.
 */
export const REFERRAL_FILTER_STATUSES = [
  "review",
  "joined",
  "held",
  "rewarded",
  "void",
] as const;

export const adminReferralFiltersSchema = z.object({
  status: optional(z.enum(REFERRAL_FILTER_STATUSES)),
  page,
  pageSize,
});

export type AdminReferralFilters = z.infer<typeof adminReferralFiltersSchema>;

export function parseAdminReferralFilters(
  input: SearchParamsInput,
): AdminReferralFilters {
  return adminReferralFiltersSchema.parse(toRecord(input));
}

/** The referral list's URL query: the inverse of the parser. */
export function adminReferralFiltersToParams(
  filters: AdminReferralFilters,
): URLSearchParams {
  const params = new URLSearchParams();
  if (filters.status !== undefined) {
    params.set("status", filters.status);
  }
  if (filters.page !== 1) {
    params.set("page", String(filters.page));
  }
  if (filters.pageSize !== DEFAULT_PAGE_SIZE) {
    params.set("pageSize", String(filters.pageSize));
  }
  return params;
}

/**
 * The waitlist (`/admin/waitlist`): `?status=invited|joined&q=&page=
 * &pageSize=`. No `status` is the people still waiting; `q` matches the
 * address.
 */
export const WAITLIST_STATUSES = ["waiting", "invited", "joined"] as const;
export type WaitlistStatus = (typeof WAITLIST_STATUSES)[number];

export const adminWaitlistFiltersSchema = z.object({
  status: z.enum(WAITLIST_STATUSES).catch("waiting"),
  q: optional(
    z
      .string()
      .trim()
      .min(1)
      .transform((value) => value.slice(0, 200)),
  ),
  page,
  pageSize,
});

export type AdminWaitlistFilters = z.infer<typeof adminWaitlistFiltersSchema>;

export function parseAdminWaitlistFilters(
  input: SearchParamsInput,
): AdminWaitlistFilters {
  return adminWaitlistFiltersSchema.parse(toRecord(input));
}

/** The waitlist's URL query: the inverse of `parseAdminWaitlistFilters`. */
export function adminWaitlistFiltersToParams(
  filters: AdminWaitlistFilters,
): URLSearchParams {
  const params = new URLSearchParams();
  if (filters.status !== "waiting") {
    params.set("status", filters.status);
  }
  if (filters.q !== undefined) {
    params.set("q", filters.q);
  }
  if (filters.page !== 1) {
    params.set("page", String(filters.page));
  }
  if (filters.pageSize !== DEFAULT_PAGE_SIZE) {
    params.set("pageSize", String(filters.pageSize));
  }
  return params;
}

/** Gift codes (`/admin/gifts`): `?q=&page=&pageSize=`; `q` is a name or a code. */
export const adminGiftFiltersSchema = z.object({
  q: optional(
    z
      .string()
      .trim()
      .min(1)
      .transform((value) => value.slice(0, 200)),
  ),
  page,
  pageSize,
});

export type AdminGiftFilters = z.infer<typeof adminGiftFiltersSchema>;

export function parseAdminGiftFilters(
  input: SearchParamsInput,
): AdminGiftFilters {
  return adminGiftFiltersSchema.parse(toRecord(input));
}

/** The gift list's URL query: the inverse of `parseAdminGiftFilters`. */
export function adminGiftFiltersToParams(
  filters: AdminGiftFilters,
): URLSearchParams {
  const params = new URLSearchParams();
  if (filters.q !== undefined) {
    params.set("q", filters.q);
  }
  if (filters.page !== 1) {
    params.set("page", String(filters.page));
  }
  if (filters.pageSize !== DEFAULT_PAGE_SIZE) {
    params.set("pageSize", String(filters.pageSize));
  }
  return params;
}

/**
 * Reported links (`/admin/reports`): `?status=removed|dismissed&page=
 * &pageSize=`. No `status` is the reports waiting for an admin.
 */
export const REPORT_STATUSES = ["open", "removed", "dismissed"] as const;

export const adminReportFiltersSchema = z.object({
  status: z.enum(REPORT_STATUSES).catch("open"),
  page,
  pageSize,
});

export type AdminReportFilters = z.infer<typeof adminReportFiltersSchema>;

export function parseAdminReportFilters(
  input: SearchParamsInput,
): AdminReportFilters {
  return adminReportFiltersSchema.parse(toRecord(input));
}

/** The reports' URL query: the inverse of `parseAdminReportFilters`. */
export function adminReportFiltersToParams(
  filters: AdminReportFilters,
): URLSearchParams {
  const params = new URLSearchParams();
  if (filters.status !== "open") {
    params.set("status", filters.status);
  }
  if (filters.page !== 1) {
    params.set("page", String(filters.page));
  }
  if (filters.pageSize !== DEFAULT_PAGE_SIZE) {
    params.set("pageSize", String(filters.pageSize));
  }
  return params;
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

/** The sections of one user's page, `?tab=` (UI state only). */
export const ADMIN_USER_TABS = [
  "usage",
  "credits",
  "runs",
  "security",
  "activity",
] as const;
export type AdminUserTab = (typeof ADMIN_USER_TABS)[number];

/** An untrusted `?tab=` to a section (`usage` by default). */
export function parseAdminUserTab(value: unknown): AdminUserTab {
  const first = Array.isArray(value) ? value[0] : value;
  return ADMIN_USER_TABS.find((tab) => tab === first) ?? "usage";
}

/** One user's chats (`/admin/users/<id>/chats`): `?page=`. */
export interface AdminChatListOptions {
  page: number;
}

export function parseAdminChatList(
  input: SearchParamsInput,
): AdminChatListOptions {
  return { page: page.parse(toRecord(input).page) };
}

/** The chat list's URL query: the inverse of `parseAdminChatList`. */
export function adminChatListToParams(
  options: AdminChatListOptions,
): URLSearchParams {
  const params = new URLSearchParams();
  if (options.page !== 1) {
    params.set("page", String(options.page));
  }
  return params;
}

/**
 * One chat (`/admin/users/<id>/chats/<chatId>`): `?message=<id>` shows the
 * branch through that message and scrolls to it. Without it: the owner's
 * selected branch.
 */
export interface AdminChatViewOptions {
  message?: string;
}

const messageId = z
  .uuid()
  .transform((value) => value.toLowerCase())
  .optional()
  .catch(undefined);

export function parseAdminChatView(
  input: SearchParamsInput,
): AdminChatViewOptions {
  const message = messageId.parse(toRecord(input).message);
  return message === undefined ? {} : { message };
}

/** The chat view's URL query: the inverse of `parseAdminChatView`. */
export function adminChatViewToParams(
  options: AdminChatViewOptions,
): URLSearchParams {
  const params = new URLSearchParams();
  if (options.message !== undefined) {
    params.set("message", options.message);
  }
  return params;
}

/** `?range=` of the overview and usage pages (7d / 30d / 90d). */
export function parseAdminRange(input: SearchParamsInput): UsageRange {
  return parseUsageRange(toRecord(input).range ?? DEFAULT_USAGE_RANGE);
}

/** The revenue page's preset ranges; `12m` is the default. */
export const REVENUE_PRESETS = ["30d", "90d", "12m", "ytd", "all"] as const;
export type RevenuePreset = (typeof REVENUE_PRESETS)[number];
export const DEFAULT_REVENUE_PRESET: RevenuePreset = "12m";

/**
 * The revenue page's range: a preset (`?range=90d`), or inclusive UTC days
 * (`?from=2026-01-01&to=2026-03-31`). A custom range needs both days in
 * order; anything else is the default preset. How far it may reach is
 * decided when it is resolved (`revenueWindow`).
 */
export type RevenueRange =
  { preset: RevenuePreset } | { from: string; to: string };

export function parseRevenueRange(input: SearchParamsInput): RevenueRange {
  const record = toRecord(input);
  const from = day.safeParse(record.from);
  const to = day.safeParse(record.to);
  if (from.success && to.success && from.data <= to.data) {
    return { from: from.data, to: to.data };
  }
  const preset = REVENUE_PRESETS.find((value) => value === record.range);
  return { preset: preset ?? DEFAULT_REVENUE_PRESET };
}

/** The revenue range's URL query: the inverse of `parseRevenueRange`. */
export function revenueRangeToParams(range: RevenueRange): URLSearchParams {
  const params = new URLSearchParams();
  if ("from" in range) {
    params.set("from", range.from);
    params.set("to", range.to);
  } else if (range.preset !== DEFAULT_REVENUE_PRESET) {
    params.set("range", range.preset);
  }
  return params;
}

/** The page of the revenue page's cancellation answers, `?cancellations=`. */
export function parseAdminCancellationsPage(input: SearchParamsInput): number {
  return page.parse(toRecord(input).cancellations);
}

/**
 * The query keys a new revenue range replaces (`useAdminUrl`): its own, and
 * the page of the answers, which starts over.
 */
export const REVENUE_RANGE_KEYS = [
  "range",
  "from",
  "to",
  "cancellations",
] as const;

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
