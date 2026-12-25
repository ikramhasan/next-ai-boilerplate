import type { AdminCreditSettingsHandlers } from "@/components/admin/admin-credit-settings";
import type { AdminEmailDomainsHandlers } from "@/components/admin/admin-email-domains";
import type { AdminEventView } from "@/components/admin/admin-event";
import type { AdminFeedbackListRow } from "@/components/admin/admin-feedback";
import type { AdminGiftHandlers } from "@/components/admin/admin-gifts";
import type { AdminReferralTermsHandlers } from "@/components/admin/admin-referral-terms";
import type { AdminReferralHandlers } from "@/components/admin/admin-referrals";
import type { AdminReportHandlers } from "@/components/admin/admin-reports";
import type { AdminUserCreditsHandlers } from "@/components/admin/admin-user-credits";
import type { AdminUserListData } from "@/components/admin/admin-users-table";
import type {
  AdminWaitlistHandlers,
  AdminWaitlistListRow,
} from "@/components/admin/admin-waitlist";
import type { AdminEventActor } from "@/lib/admin/events";
import {
  type AdminUserFilters,
  parseAdminUserFilters,
} from "@/lib/admin/filters";
import type { AdminOverview } from "@/lib/admin/overview";
import type {
  AdminUserCredits,
  AdminUserDetail,
} from "@/lib/admin/user-detail";
import type { AdminUserRow } from "@/lib/admin/users";
import type { UsageSummary } from "@/lib/ai/chat/data";
import {
  DEFAULT_CREDIT_MARKUP_BPS,
  MICRO_CREDITS_PER_CREDIT,
} from "@/lib/ai/limits";
import type { ActionResult } from "@/lib/auth/action";
import { chargeMicros } from "@/lib/credits/math";
import { DEFAULT_REFERRAL_TERMS } from "@/lib/referrals/limits";
import { typicalMonth } from "@/stories/usage-fixtures";

/*
 * Admin area fixtures: a believable demo set, and the worst realistic case
 * (break-ui): very long names and unbreakable emails, one-letter names,
 * emoji and non-Latin names, no avatars, huge counts and amounts, zero of
 * everything, bans with long reasons. Times are fixed so stories render
 * the same on the server and in the browser.
 */

export const ADMIN_NOW = new Date("2026-12-14T12:00:00Z");
const DAY = 24 * 60 * 60 * 1000;
const USD = 1_000_000_000;

/** Whole or fractional credits as micro-credits. */
function credits(n: number): number {
  return Math.round(n * MICRO_CREDITS_PER_CREDIT);
}

function ago(ms: number): Date {
  return new Date(ADMIN_NOW.getTime() - ms);
}

let sequence = 0;
function uuid(): string {
  sequence += 1;
  return `01a27465-0000-7000-8000-${String(sequence).padStart(12, "0")}`;
}

function row(patch: Partial<AdminUserRow>): AdminUserRow {
  return {
    id: uuid(),
    name: "Ada Lovelace",
    email: "ada@example.com",
    emailVerified: true,
    twoFactorEnabled: false,
    admin: false,
    ban: null,
    createdAt: ago(40 * DAY),
    lastActiveAt: ago(2 * 60 * 60 * 1000),
    lastSignInAt: ago(DAY),
    turns: 42,
    tokens: 1_250_000,
    spendNanoUsd: Math.round(3.42 * USD),
    spendTodayNanoUsd: Math.round(0.37 * USD),
    ...patch,
  };
}

export const demoRows: AdminUserRow[] = [
  row({
    name: "Ada Lovelace",
    email: "ada@example.com",
    twoFactorEnabled: true,
  }),
  row({
    name: "Grace Hopper",
    email: "grace@navy.example",
    admin: true,
    twoFactorEnabled: true,
    turns: 188,
    tokens: 9_800_000,
    spendNanoUsd: Math.round(24.1 * USD),
    spendTodayNanoUsd: Math.round(4.2 * USD),
  }),
  row({
    name: "Alan Turing",
    email: "alan@bletchley.example",
    ban: {
      reason: "Automated traffic",
      createdAt: ago(3 * DAY),
      expiresAt: new Date(ADMIN_NOW.getTime() + 4 * DAY),
    },
    lastActiveAt: ago(3 * DAY),
    spendTodayNanoUsd: 0,
  }),
  row({
    name: "Barbara Liskov",
    email: "barbara@example.org",
    emailVerified: false,
    lastActiveAt: null,
    turns: 0,
    tokens: 0,
    spendNanoUsd: 0,
    spendTodayNanoUsd: 0,
  }),
  row({
    name: "Edsger Dijkstra",
    email: "edsger@example.nl",
    spendTodayNanoUsd: Math.round(21.5 * USD),
    turns: 97,
  }),
];

export const worstRows: AdminUserRow[] = [
  row({
    name: "Aleksandra Wiśniewska-Kowalczyk Montgomery-Featherstonehaugh von Habsburg-Lothringen",
    email:
      "aleksandra.wisniewska-kowalczyk@northwind-industries-holdings-international.example.co.uk",
    turns: 1_284_301,
    tokens: 98_765_432_109,
    spendNanoUsd: 987_654 * USD,
    spendTodayNanoUsd: 12_345 * USD,
    admin: true,
    twoFactorEnabled: true,
  }),
  row({
    name: "Jo",
    email: "bartholomew.fitzgerald@northwind-industries-holdings.example.com",
    ban: {
      reason:
        "Repeated automated traffic from rotating addresses after two warnings; see the ticket thread for the full history of the account and the evidence collected over the last month.",
      createdAt: ago(10 * DAY),
      expiresAt: null,
    },
    emailVerified: false,
    lastActiveAt: ago(400 * DAY),
    createdAt: ago(900 * DAY),
  }),
  row({
    name: "🦄 Ünïcörn 李小龍",
    email: "u@x.io",
    turns: 1,
    tokens: 1,
    spendNanoUsd: 1,
    spendTodayNanoUsd: 0,
  }),
  row({
    name: "",
    email: "no-name-at-all@example.com",
    lastActiveAt: null,
    lastSignInAt: null,
    turns: 0,
    tokens: 0,
    spendNanoUsd: 0,
    spendTodayNanoUsd: 0,
  }),
  row({
    name: "Thurston Howell III",
    email: "th3@example.com",
  }),
];

export function listOf(
  rows: readonly AdminUserRow[],
  patch: Partial<AdminUserListData> = {},
): AdminUserListData {
  return {
    rows,
    total: rows.length,
    page: 1,
    pageSize: 25,
    pageCount: 1,
    ...patch,
  };
}

export const defaultFilters: AdminUserFilters = parseAdminUserFilters({});
export const narrowedFilters: AdminUserFilters = parseAdminUserFilters({
  q: "northwind-industries-holdings-international",
  status: "banned",
  role: "user",
  twoFactor: "off",
  joinedFrom: "2026-01-01",
  joinedTo: "2026-12-14",
  activeFrom: "2026-11-01",
  spendMin: "1.5",
  spendMax: "250",
  period: "7d",
  sort: "spend",
});

function series(days: number, scale: number) {
  return Array.from({ length: days }, (_, index) => {
    const day = new Date(ADMIN_NOW.getTime() - (days - 1 - index) * DAY)
      .toISOString()
      .slice(0, 10);
    const wave = 1 + Math.sin(index / 3) * 0.4 + index / days;
    return {
      day,
      signups: Math.round(6 * wave * scale),
      activeUsers: Math.round(40 * wave * scale),
      costNanoUsd: Math.round(12 * wave * scale * USD),
      totalTokens: Math.round(4_000_000 * wave * scale),
    };
  });
}

export const demoOverview: AdminOverview = {
  range: "30d",
  users: {
    total: 1284,
    verified: 1161,
    unverified: 123,
    twoFactor: 288,
    banned: 9,
    admins: 3,
  },
  newUsers: {
    today: { current: 7, previous: 5 },
    last7d: { current: 61, previous: 48 },
    last30d: { current: 214, previous: 230 },
  },
  activeUsers: {
    today: { current: 143, previous: 150 },
    last7d: { current: 512, previous: 470 },
    last30d: { current: 868, previous: 801 },
  },
  chats: { total: 18_220, last30d: 3_410 },
  messages: { total: 241_009, last30d: 40_112 },
  turns: { total: 120_480, last30d: 20_051, runningNow: 4 },
  failures7d: { failed: 31, ended: 4_870, rate: 31 / 4_870 },
  spend: {
    todayNanoUsd: Math.round(83.4 * USD),
    last7dNanoUsd: Math.round(512.9 * USD),
    last30dNanoUsd: Math.round(1_904.2 * USD),
  },
  series: series(30, 1),
  topSpenders: [
    ...demoRows.slice(0, 4).map((entry, index) => ({
      userId: entry.id,
      name: entry.name,
      email: entry.email,
      costNanoUsd: Math.round((48 - index * 9) * USD),
      totalTokens: 14_000_000 - index * 2_000_000,
      modelCalls: 900 - index * 120,
      unpricedCalls: 0,
    })),
    // Calls of deleted accounts: kept, counted together, no link.
    {
      userId: null,
      name: null,
      email: null,
      costNanoUsd: Math.round(9.5 * USD),
      totalTokens: 3_100_000,
      modelCalls: 240,
      unpricedCalls: 0,
    },
  ],
};

export const worstOverview: AdminOverview = {
  ...demoOverview,
  users: {
    total: 12_345_678,
    verified: 12_000_001,
    unverified: 345_677,
    twoFactor: 1,
    banned: 98_765,
    admins: 1,
  },
  newUsers: {
    today: { current: 0, previous: 0 },
    last7d: { current: 123_456, previous: 1 },
    last30d: { current: 1_234_567, previous: 0 },
  },
  activeUsers: {
    today: { current: 0, previous: 9 },
    last7d: { current: 9_876_543, previous: 9_876_543 },
    last30d: { current: 11_000_000, previous: 12_000_000 },
  },
  turns: { total: 9_999_999_999, last30d: 987_654_321, runningNow: 12_345 },
  failures7d: { failed: 9_999, ended: 10_000, rate: 0.9999 },
  spend: {
    todayNanoUsd: 987_654 * USD,
    last7dNanoUsd: 5_000_000 * USD,
    last30dNanoUsd: 25_000_000 * USD,
  },
  series: series(30, 400),
  topSpenders: worstRows.map((entry, index) => ({
    userId: entry.id,
    name: entry.name,
    email: entry.email,
    costNanoUsd: (99_999 - index * 9_000) * USD,
    totalTokens: 98_765_432_109 - index,
    modelCalls: 1_000_000,
    unpricedCalls: 3,
  })),
};

export const emptyOverview: AdminOverview = {
  ...demoOverview,
  users: {
    total: 1,
    verified: 1,
    unverified: 0,
    twoFactor: 1,
    banned: 0,
    admins: 1,
  },
  newUsers: {
    today: { current: 1, previous: 0 },
    last7d: { current: 1, previous: 0 },
    last30d: { current: 1, previous: 0 },
  },
  activeUsers: {
    today: { current: 0, previous: 0 },
    last7d: { current: 0, previous: 0 },
    last30d: { current: 0, previous: 0 },
  },
  chats: { total: 0, last30d: 0 },
  messages: { total: 0, last30d: 0 },
  turns: { total: 0, last30d: 0, runningNow: 0 },
  failures7d: { failed: 0, ended: 0, rate: null },
  spend: {
    ...demoOverview.spend,
    todayNanoUsd: 0,
    last7dNanoUsd: 0,
    last30dNanoUsd: 0,
  },
  series: series(30, 0),
  topSpenders: [],
};

function event(patch: Partial<AdminEventView>): AdminEventView {
  return {
    id: uuid(),
    createdAt: ago(60 * 60 * 1000),
    actorUserId: demoRows[1]?.id ?? null,
    actorLabel: "grace@navy.example",
    action: "user.ban",
    targetUserId: demoRows[2]?.id ?? null,
    targetEmail: "alan@bletchley.example",
    details: null,
    ip: "203.0.113.7",
    ...patch,
  };
}

export const demoEvents: AdminEventView[] = [
  event({
    createdAt: ago(5 * 60 * 1000),
    details: {
      reason: "Automated traffic",
      expiresAt: new Date(ADMIN_NOW.getTime() + 4 * DAY).toISOString(),
      sessionsRevoked: 3,
    },
  }),
  event({
    createdAt: ago(2 * 60 * 60 * 1000),
    action: "user.spend_cap",
    targetEmail: "edsger@example.nl",
    targetUserId: demoRows[4]?.id ?? null,
    details: { previousCapNanoUsd: null, capNanoUsd: 25 * USD },
  }),
  event({
    createdAt: ago(3 * 60 * 60 * 1000),
    action: "user.credit_adjust",
    targetEmail: "ada@example.com",
    targetUserId: demoRows[0]?.id ?? null,
    details: {
      amountMicros: credits(250),
      reason: "Refund for the outage on Dec 12",
      remainingMicros: credits(437.52),
    },
  }),
  event({
    createdAt: ago(5 * 60 * 60 * 1000),
    action: "settings.credit_markup",
    targetEmail: null,
    targetUserId: null,
    details: {
      previousBps: null,
      bps: 10_000,
      previousInForceBps: 7500,
      inForceBps: 10_000,
    },
  }),
  event({
    createdAt: ago(6 * 60 * 60 * 1000),
    action: "settings.signup_credits",
    targetEmail: null,
    targetUserId: null,
    details: {
      previousMicros: null,
      micros: credits(1000),
      previousInForceMicros: credits(500),
      inForceMicros: credits(1000),
    },
  }),
  event({
    createdAt: ago(DAY),
    action: "settings.chat_enabled",
    targetEmail: null,
    targetUserId: null,
    details: { previous: true, enabled: false },
  }),
  event({
    createdAt: ago(DAY + 60_000),
    action: "settings.chat_enabled",
    targetEmail: null,
    targetUserId: null,
    details: { previous: false, enabled: true },
  }),
  event({
    createdAt: ago(2 * DAY),
    action: "chat.view",
    targetEmail: "ada@example.com",
    targetUserId: demoRows[0]?.id ?? null,
    details: { chatId: "6f1c2b9e-1d1a-4c55-9a52-0c3a1f7e5b21" },
    liveChatId: "6f1c2b9e-1d1a-4c55-9a52-0c3a1f7e5b21",
  }),
  event({
    createdAt: ago(2 * DAY + 60_000),
    action: "chat.list",
    targetEmail: "ada@example.com",
    targetUserId: demoRows[0]?.id ?? null,
  }),
  event({
    createdAt: ago(3 * DAY),
    action: "user.revoke_sessions",
    targetEmail: "ada@example.com",
    targetUserId: demoRows[0]?.id ?? null,
    details: { sessionsRevoked: 2 },
  }),
  event({
    createdAt: ago(30 * DAY),
    actorUserId: null,
    actorLabel: "cli",
    action: "admin.grant",
    targetEmail: "grace@navy.example",
    targetUserId: demoRows[1]?.id ?? null,
    details: { grantedBy: "cli:ops" },
    ip: null,
  }),
];

export const worstEvents: AdminEventView[] = [
  event({
    actorLabel:
      "aleksandra.wisniewska-kowalczyk@northwind-industries-holdings-international.example.co.uk",
    targetEmail:
      "bartholomew.fitzgerald@northwind-industries-holdings.example.com",
    details: {
      reason:
        "Repeated automated traffic from rotating addresses after two warnings; see the ticket thread for the full history of the account and the evidence collected over the last month.",
      expiresAt: null,
      sessionsRevoked: 1_284,
    },
    ip: "2001:0db8:85a3:0000:0000:8a2e:0370:7334",
  }),
  event({
    action: "user.spend_cap",
    targetUserId: null,
    targetEmail: null,
    details: { previousCapNanoUsd: 100_000 * USD, capNanoUsd: 0 },
  }),
  event({ action: "user.unban", details: { wasBanned: false } }),
  event({
    action: "user.credit_adjust",
    targetEmail:
      "bartholomew.fitzgerald@northwind-industries-holdings.example.com",
    details: {
      amountMicros: -credits(1_000_000),
      reason:
        "Clawback: credits granted twice by mistake in the enterprise migration (ticket #48213). See the thread with finance for the reconciliation; the customer agreed to the correction.",
      remainingMicros: -credits(1234.37),
    },
  }),
  event({
    action: "settings.credit_markup",
    targetEmail: null,
    targetUserId: null,
    details: { previousBps: 100_000, bps: null },
  }),
  event({
    action: "settings.signup_credits",
    targetEmail: null,
    targetUserId: null,
    details: { previousMicros: credits(100_000), micros: 0 },
  }),
  event({ action: "user.credit_adjust", details: null }),
  event({ action: "user.something_new", details: { weird: [1, 2, 3] } }),
  event({
    action: "chat.view",
    targetEmail:
      "bartholomew.fitzgerald@northwind-industries-holdings.example.com",
    details: { chatId: "0b7d7f4e-3c2a-4e7b-8f5d-2a9c6e1b4d30" },
    liveChatId: null,
  }),
  event({
    action: "chat.list",
    targetUserId: null,
    targetEmail: null,
  }),
  event({ action: "user.ban", details: null }),
];

export const demoActors: AdminEventActor[] = [
  { value: demoRows[1]?.id ?? "", label: "grace@navy.example" },
  { value: "cli", label: "cli" },
];

/**
 * A usage summary with what it was charged: every priced call at the
 * default markup plus a little estimated cost (unpriced, cut off).
 */
export function withCredits(summary: UsageSummary): UsageSummary {
  const estimatedCostNanoUsd = Math.round(summary.totals.costNanoUsd * 0.012);
  return {
    ...summary,
    credits: {
      creditMicros: chargeMicros(
        summary.totals.costNanoUsd + estimatedCostNanoUsd,
        DEFAULT_CREDIT_MARKUP_BPS,
      ),
      estimatedCostNanoUsd,
    },
  };
}

/** A typical account: the sign-up credits and one refund, some used. */
export const demoCredits: AdminUserCredits = {
  balance: {
    grantedMicros: credits(750),
    usedMicros: credits(312.48),
    remainingMicros: credits(750 - 312.48),
  },
  signupGrantIssued: true,
  grants: [
    {
      id: uuid(),
      kind: "admin",
      amountMicros: credits(250),
      note: "Refund for the outage on Dec 12",
      createdAt: ago(2 * DAY),
      createdByEmail: "grace@navy.example",
    },
    {
      id: uuid(),
      kind: "signup",
      amountMicros: credits(500),
      note: null,
      createdAt: ago(40 * DAY),
      createdByEmail: null,
    },
  ],
  grantsTotal: 2,
};

/**
 * The worst case: huge grants, more used than granted (below zero), long
 * reasons with line breaks, a deleted admin, a long admin email, more
 * grants than the page lists.
 */
export const worstCredits: AdminUserCredits = {
  balance: {
    grantedMicros: credits(12_345_678),
    usedMicros: credits(12_346_912.37),
    remainingMicros: credits(12_345_678 - 12_346_912.37),
  },
  signupGrantIssued: true,
  grants: [
    {
      id: uuid(),
      kind: "admin",
      amountMicros: -credits(1_000_000),
      note: "Clawback: credits granted twice by mistake in the enterprise migration (ticket #48213).\nSee the thread with finance for the reconciliation; the customer was told on Dec 13 and agreed to the correction, which leaves the account overdrawn until the next invoice.",
      createdAt: ago(60 * 1000),
      createdByEmail:
        "aleksandra.wisniewska-kowalczyk@northwind-industries-holdings-international.example.co.uk",
    },
    {
      id: uuid(),
      kind: "admin",
      amountMicros: credits(1_000_000),
      note: "Enterprise pilot",
      createdAt: ago(3 * DAY),
      createdByEmail: null,
    },
    {
      id: uuid(),
      kind: "admin",
      amountMicros: credits(1),
      note: "x",
      createdAt: ago(9 * DAY),
      createdByEmail: "jo@example.com",
    },
    {
      id: uuid(),
      kind: "signup",
      amountMicros: 0,
      // As `issueSignupGrant` writes it (SIGNUP_ALREADY_CLAIMED_NOTE).
      note: "No sign-up credits: they were already claimed for this email address (an earlier or deleted account, or the same address with a +tag).",
      createdAt: ago(170 * DAY),
      createdByEmail: null,
    },
  ],
  grantsTotal: 340,
};

/** An account that has not used the chat since credits exist. */
export const noGrantCredits: AdminUserCredits = {
  balance: { grantedMicros: 0, usedMicros: 0, remainingMicros: 0 },
  signupGrantIssued: false,
  grants: [],
  grantsTotal: 0,
};

/** Not signed in since credits exist, but an admin already added some. */
export const adminOnlyCredits: AdminUserCredits = {
  balance: {
    grantedMicros: credits(100),
    usedMicros: 0,
    remainingMicros: credits(100),
  },
  signupGrantIssued: false,
  grants: [
    {
      id: uuid(),
      kind: "admin",
      amountMicros: credits(100),
      note: "Welcome credits for the beta cohort",
      createdAt: ago(DAY),
      createdByEmail: "grace@navy.example",
    },
  ],
  grantsTotal: 1,
};

export function detailFor(
  user: AdminUserRow,
  patch: Partial<AdminUserDetail> = {},
): AdminUserDetail {
  // Ids derived from the user: the same on every render, server and client.
  let count = 0;
  const uuid = () => {
    count += 1;
    return `${user.id.slice(0, 24)}${String(900_000 + count).padStart(12, "0")}`;
  };
  const runs = Array.from({ length: 6 }, (_, index) => ({
    id: uuid(),
    startedAt: ago(index * 7 * 60 * 60 * 1000 + 600_000),
    finishedAt: ago(index * 7 * 60 * 60 * 1000),
    trigger: index === 2 ? "regenerate" : "submit",
    requestedModel: index % 3 === 0 ? "claude-opus-5-6" : "claude-sonnet-5-6",
    servedModel: index === 1 ? "claude-haiku-5-5" : null,
    effort: "medium",
    status:
      ["completed", "completed", "failed", "stopped", "running", "refused"][
        index
      ] ?? "completed",
    errorKind: index === 2 ? ("overloaded" as const) : null,
    finishReason: "stop",
    totalTokens: 26_700 * (index + 1),
    costNanoUsd: Math.round(0.094 * (index + 1) * USD),
    unpricedCalls: index === 5 ? 1 : 0,
    creditMicros: chargeMicros(
      Math.round(0.094 * (index + 1) * USD),
      DEFAULT_CREDIT_MARKUP_BPS,
    ),
    durationMs: index === 4 ? null : 7_900 * (index + 1),
    timeToFirstTokenMs: 850,
    modelCalls: index + 1,
    toolCalls: index % 2,
  }));
  return {
    user,
    adminGrantedAt: user.admin ? ago(90 * DAY) : null,
    passkeys: 2,
    sessions: {
      active: 2,
      latest: {
        ipAddress: "203.0.113.7",
        userAgent:
          "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/130.0.0.0 Safari/537.36",
        lastActiveAt: ago(600_000),
      },
      list: [
        {
          createdAt: ago(5 * DAY),
          lastActiveAt: ago(600_000),
          expiresAt: new Date(ADMIN_NOW.getTime() + 2 * DAY),
          ipAddress: "203.0.113.7",
          userAgent:
            "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/130.0.0.0 Safari/537.36",
        },
        {
          createdAt: ago(20 * DAY),
          lastActiveAt: ago(2 * DAY),
          expiresAt: new Date(ADMIN_NOW.getTime() + DAY),
          ipAddress: "2001:0db8:85a3:0000:0000:8a2e:0370:7334",
          userAgent:
            "Mozilla/5.0 (iPhone; CPU iPhone OS 18_0 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.0 Mobile/15E148 Safari/604.1",
        },
      ],
    },
    usage: withCredits(typicalMonth.summary),
    today: typicalMonth.today,
    runs: { rows: runs, total: 46, page: 1, pageSize: 20, pageCount: 3 },
    authEvents: {
      rows: [
        "sign_in",
        "two_factor_failed",
        "sign_in_failed",
        "passkey_added",
        "email_verified",
        "sign_up",
      ].map((type, index) => ({
        id: uuid(),
        type,
        createdAt: ago(index * DAY + 3_600_000),
        ipAddress: index === 2 ? null : "203.0.113.7",
        userAgent:
          index === 3
            ? "curl/8.5.0"
            : "Mozilla/5.0 (Windows NT 10.0) Firefox/133.0",
        detail: null,
      })),
      total: 6,
      page: 1,
      pageSize: 20,
      pageCount: 1,
    },
    chats: 128,
    adminEvents: demoEvents.slice(0, 2).map((entry) => ({
      ...entry,
      createdAt: new Date(entry.createdAt),
      userAgent: null,
      liveChatId: entry.liveChatId ?? null,
    })),
    credits: demoCredits,
    ...patch,
  };
}

/**
 * Fake sudo actions for stories: the first call asks for the password (as
 * the real server does when the last confirmation is over 10 minutes old);
 * the password "admin" confirms, anything else is wrong. Then each answers
 * with `data(input)`.
 */
function fakeSudo() {
  let confirmed = false;
  const wait = () => new Promise((resolve) => setTimeout(resolve, 500));
  return {
    action<T>(data: (input: unknown) => T) {
      return async (input: unknown): Promise<ActionResult<T>> => {
        await wait();
        if (!confirmed) {
          return {
            ok: false,
            status: 403,
            error: "Confirm your password first.",
            code: "reauthenticate",
          };
        }
        return { ok: true, data: data(input) };
      };
    },
    confirmPassword: async ({
      password,
    }: {
      password: string;
    }): Promise<ActionResult> => {
      await wait();
      if (password !== "admin") {
        return {
          ok: false,
          status: 400,
          error: "That password is not correct.",
        };
      }
      confirmed = true;
      return { ok: true, data: null };
    },
  };
}

/** The credit settings' actions, faked (`fakeSudo`). */
export function fakeCreditSettingsHandlers(): AdminCreditSettingsHandlers {
  const sudo = fakeSudo();
  return {
    setCreditMarkup: sudo.action((input) => {
      const percent = (input as { markupPercent: number | null }).markupPercent;
      const bps = percent === null ? null : Math.round(percent * 100);
      return { bps, inForceBps: bps ?? DEFAULT_CREDIT_MARKUP_BPS };
    }),
    setSignupCredits: sudo.action((input) => {
      const amount = (input as { credits: number | null }).credits;
      const micros = amount === null ? null : credits(amount);
      return { micros, inForceMicros: micros ?? credits(500) };
    }),
    confirmPassword: sudo.confirmPassword,
  };
}

/** The referral terms and decisions, faked (`fakeSudo`). */
export function fakeReferralTermsHandlers(): AdminReferralTermsHandlers {
  const sudo = fakeSudo();
  return {
    setReferralTerms: sudo.action(() => DEFAULT_REFERRAL_TERMS),
    confirmPassword: sudo.confirmPassword,
  };
}

export function fakeReferralHandlers(): AdminReferralHandlers {
  const sudo = fakeSudo();
  return {
    approveReferral: sudo.action(() => ({ outcome: "rewarded" as const })),
    rejectReferral: sudo.action(() => ({ rejected: true as const })),
    confirmPassword: sudo.confirmPassword,
  };
}

/** Making and ending gift codes, faked (`fakeSudo`). */
export function fakeGiftHandlers(): AdminGiftHandlers {
  const sudo = fakeSudo();
  return {
    createGift: sudo.action((input) => {
      const { kind, people } = input as { kind: string; people: number };
      const count = kind === "shared" ? 1 : people;
      return {
        id: "gift",
        codes: Array.from(
          { length: count },
          (_, index) => `K7M29QXRABCD${String(2222 + index)}`,
        ),
      };
    }),
    endGift: sudo.action(() => ({ ended: true })),
    confirmPassword: sudo.confirmPassword,
  };
}

/** Decisions about reported links, faked (`fakeSudo`). */
export function fakeReportHandlers(): AdminReportHandlers {
  const sudo = fakeSudo();
  return {
    takeDownShare: sudo.action(() => ({ removed: true as const })),
    restoreShare: sudo.action(() => ({ restored: true as const })),
    dismissShareReports: sudo.action(() => ({ dismissed: 1 })),
    confirmPassword: sudo.confirmPassword,
  };
}

/** Email domain rules, faked (`fakeSudo`). */
export function fakeEmailDomainsHandlers(): AdminEmailDomainsHandlers {
  const sudo = fakeSudo();
  return {
    setEmailDomainRule: sudo.action(
      (input) => input as { domain: string; rule: "allow" | "block" },
    ),
    removeEmailDomainRule: sudo.action(() => ({ removed: true as const })),
    confirmPassword: sudo.confirmPassword,
  };
}

/** The credit adjustment, faked (`fakeSudo`) against `remainingMicros`. */
export function fakeUserCreditsHandlers(
  remainingMicros: number,
): AdminUserCreditsHandlers {
  const sudo = fakeSudo();
  return {
    adjustUserCredits: sudo.action((input) => {
      const amountMicros = credits((input as { credits: number }).credits);
      return {
        grantId: "01a27465-0000-7000-8000-999999999999",
        amountMicros,
        remainingMicros: remainingMicros + amountMicros,
      };
    }),
    confirmPassword: sudo.confirmPassword,
  };
}

/* Feedback (`/admin/feedback`): ratings and notes, never the answer. */

const MINUTE = 60 * 1000;

function feedbackId(index: number): string {
  return `0193b2a4-0000-7000-9000-${String(index).padStart(12, "0")}`;
}

function feedback(
  index: number,
  patch: Partial<AdminFeedbackListRow> = {},
): AdminFeedbackListRow {
  return {
    id: feedbackId(index),
    rating: "up",
    comment: null,
    createdAt: new Date(ADMIN_NOW.getTime() - index * 47 * MINUTE),
    user: {
      id: `0193b2a4-0000-7000-8000-${String(index % 4).padStart(12, "0")}`,
      name: "Ada Lovelace",
      email: "ada@example.com",
    },
    modelId: "claude-opus-5-6",
    chatId: feedbackId(1000 + index),
    messageId: feedbackId(2000 + index),
    ...patch,
  };
}

export const demoFeedback: AdminFeedbackListRow[] = [
  feedback(1, {
    rating: "down",
    comment:
      "It ignored the budget I gave it and suggested hotels at three times the price.",
  }),
  feedback(2, {
    comment: "Exactly the summary I needed for the board meeting. Thanks!",
    user: {
      id: "0193b2a4-0000-7000-8000-000000000002",
      name: "Grace Hopper",
      email: "grace@navy.example",
    },
    modelId: "claude-sonnet-5-6",
  }),
  feedback(3),
  feedback(4, {
    rating: "down",
    user: {
      id: "0193b2a4-0000-7000-8000-000000000003",
      name: "Alan Turing",
      email: "alan@bletchley.example",
    },
  }),
  feedback(5, {
    comment:
      "Good start, but the code sample had a bug on line 12: it reads the file twice.\nThe second half of the explanation was clear though.\nCould it show the test as well?\nAnd maybe a shorter version for the README?",
    modelId: "claude-haiku-5-5",
  }),
];

export const worstFeedback: AdminFeedbackListRow[] = [
  // The longest note the app stores (`MAX_FEEDBACK_COMMENT_CHARS`), no spaces.
  feedback(1, {
    rating: "down",
    comment:
      `https://northwind-industries-holdings.example.com/support/tickets/${"0123456789abcdef".repeat(120)}`.slice(
        0,
        2000,
      ),
    user: {
      id: "0193b2a4-0000-7000-8000-000000000011",
      name: "Aleksandra Wiśniewska-Kowalczyk von Hohenzollern-Sigmaringen",
      email: "bartholomew.fitzgerald@northwind-industries-holdings.example.com",
    },
  }),
  feedback(2, {
    comment:
      "回答はとても分かりやすかったです。ただ、最後の表の数字が一つずれていました。来週の会議の資料に使います。",
    user: {
      id: "0193b2a4-0000-7000-8000-000000000012",
      name: "J",
      email: "j@x.io",
    },
    modelId: "claude-some-retired-model-2024-01-01",
  }),
  feedback(3, {
    rating: "down",
    comment: "🙄🙄🙄 again?? 👎",
    user: {
      id: "0193b2a4-0000-7000-8000-000000000013",
      name: "🦊",
      email: "fox@example.com",
    },
    modelId: null,
  }),
  feedback(4, {
    comment: "مرحبا، الإجابة كانت ممتازة وشاملة. شكرا جزيلا!",
    user: {
      id: "0193b2a4-0000-7000-8000-000000000014",
      name: "   ",
      email: "no-name@example.com",
    },
  }),
  feedback(5, {
    rating: "down",
    comment: "Short.",
  }),
  ...Array.from({ length: 20 }, (_, index) =>
    feedback(index + 6, { rating: index % 3 === 0 ? "down" : "up" }),
  ),
];

/** The waitlist's actions, faked (`fakeSudo`). */
export function fakeWaitlistHandlers(): AdminWaitlistHandlers {
  const sudo = fakeSudo();
  return {
    inviteWaitlistEntries: sudo.action((input) => ({
      invited: (input as { ids: string[] }).ids.length,
      emailFailed: [],
    })),
    inviteWaitlistEmail: sudo.action(() => ({ invited: 1, emailFailed: [] })),
    removeWaitlistEntry: sudo.action(() => ({ removed: true as const })),
    confirmPassword: sudo.confirmPassword,
  };
}

/* Waitlist (`/admin/waitlist`): addresses and dates only. */

const HOUR = 60 * MINUTE;

function waitlistId(index: number): string {
  return `0193b2a4-0000-7000-8000-${String(700 + index).padStart(12, "0")}`;
}

export const demoWaitlist: AdminWaitlistListRow[] = [
  ["ada@example.com", 9 * 24 * HOUR, null, null],
  ["grace@navy.example", 6 * 24 * HOUR, null, null],
  ["linus@kernel.example", 3 * 24 * HOUR, 26 * HOUR, null],
  ["margaret@apollo.example", 50 * HOUR, 25 * HOUR, 20 * HOUR],
  ["tim@web.example", 30 * HOUR, null, null],
  ["katherine@nasa.example", 5 * HOUR, null, null],
  ["barbara@mit.example", 40 * MINUTE, null, null],
].map(([email, joined, invited, account], index) => ({
  id: waitlistId(index),
  email: email as string,
  createdAt: ago(joined as number),
  invitedAt: invited === null ? null : ago(invited as number),
  account:
    account === null
      ? null
      : { id: waitlistId(100 + index), createdAt: ago(account as number) },
}));

/** Unbroken and very long addresses, non-Latin and emoji local parts. */
export const worstWaitlist: AdminWaitlistListRow[] = [
  "maximiliana.alexandrina.montgomery-featherstonehaugh@a-very-long-subdomain.example-company-international.co.uk",
  `${"x".repeat(64)}@${"y".repeat(63)}.example`,
  "রবীন্দ্রনাথ@উদাহরণ.বাংলা",
  "😀🎉@emoji.example",
  "a@b.co",
  ...Array.from({ length: 20 }, (_, index) => `person${index + 1}@example.com`),
].map((email, index) => ({
  id: waitlistId(200 + index),
  email,
  createdAt: ago((400 - index) * 24 * HOUR),
  invitedAt: null,
  account: null,
}));
