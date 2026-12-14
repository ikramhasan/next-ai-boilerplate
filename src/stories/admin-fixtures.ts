import type { AdminEventView } from "@/components/admin/admin-event";
import type { AdminUserListData } from "@/components/admin/admin-users-table";
import type { AdminEventActor } from "@/lib/admin/events";
import {
  type AdminUserFilters,
  parseAdminUserFilters,
} from "@/lib/admin/filters";
import type { AdminOverview } from "@/lib/admin/overview";
import type { AdminUserDetail } from "@/lib/admin/user-detail";
import type { AdminUserRow } from "@/lib/admin/users";
import { DAILY_SPEND_CAP_NANO_USD } from "@/lib/ai/limits";
import { typicalMonth } from "@/stories/usage-fixtures";

/*
 * Admin area fixtures: a believable demo set, and the worst realistic case
 * (break-ui): very long names and unbreakable emails, one-letter names,
 * emoji and non-Latin names, no avatars, huge counts and amounts, zero of
 * everything, bans with long reasons. Times are fixed so stories render
 * the same on the server and in the browser.
 */

/** A picture avatar (inline: stories have no network). */
const AVATAR =
  "data:image/svg+xml;utf8,<svg xmlns='http://www.w3.org/2000/svg' viewBox='0 0 64 64'><rect width='64' height='64' fill='%23f59e0b'/><circle cx='32' cy='26' r='11' fill='%23fff' fill-opacity='.9'/><rect x='14' y='42' width='36' height='22' rx='11' fill='%23fff' fill-opacity='.9'/></svg>";

export const ADMIN_NOW = new Date("2026-12-14T12:00:00Z");
const DAY = 24 * 60 * 60 * 1000;
const USD = 1_000_000_000;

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
    image: null,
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
    customCapNanoUsd: null,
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
    customCapNanoUsd: 25 * USD,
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
    customCapNanoUsd: 100_000 * USD,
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
    customCapNanoUsd: 0,
  }),
  row({
    name: "Thurston Howell III",
    email: "th3@example.com",
    image: AVATAR,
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
  customLimit: "1",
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
    globalCapNanoUsd: 250 * USD,
    last7dNanoUsd: Math.round(512.9 * USD),
    last30dNanoUsd: Math.round(1_904.2 * USD),
  },
  series: series(30, 1),
  topSpenders: demoRows.slice(0, 5).map((entry, index) => ({
    userId: entry.id,
    name: entry.name,
    email: entry.email,
    costNanoUsd: Math.round((48 - index * 9) * USD),
    totalTokens: 14_000_000 - index * 2_000_000,
    modelCalls: 900 - index * 120,
    unpricedCalls: 0,
  })),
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
    globalCapNanoUsd: 250 * USD,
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
  event({ action: "user.something_new", details: { weird: [1, 2, 3] } }),
  event({ action: "user.ban", details: null }),
];

export const demoActors: AdminEventActor[] = [
  { value: demoRows[1]?.id ?? "", label: "grace@navy.example" },
  { value: "cli", label: "cli" },
];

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
    requestedModel: index % 3 === 0 ? "claude-opus-5-5" : "claude-sonnet-5-5",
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
    effectiveCapNanoUsd: user.customCapNanoUsd ?? DAILY_SPEND_CAP_NANO_USD,
    defaultCapNanoUsd: DAILY_SPEND_CAP_NANO_USD,
    usage: typicalMonth.summary,
    today: {
      ...typicalMonth.today,
      dayStart: new Date("2026-12-14T00:00:00Z"),
      resetsAt: new Date("2026-12-15T00:00:00Z"),
    },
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
    adminEvents: demoEvents.slice(0, 2).map((entry) => ({
      ...entry,
      createdAt: new Date(entry.createdAt),
      userAgent: null,
    })),
    ...patch,
  };
}
