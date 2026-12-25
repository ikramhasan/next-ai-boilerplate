import { describe, expect, it } from "vitest";
import {
  adminChatListToParams,
  adminChatViewToParams,
  adminEventFiltersToParams,
  adminFeedbackFiltersToParams,
  adminGiftFiltersToParams,
  adminReferralFiltersToParams,
  adminReportFiltersToParams,
  adminUserFiltersToParams,
  adminWaitlistFiltersToParams,
  DEFAULT_PAGE_SIZE,
  dayBounds,
  escapeLike,
  MAX_PAGE_SIZE,
  parseAdminCancellationsPage,
  parseAdminChatList,
  parseAdminChatView,
  parseAdminEventFilters,
  parseAdminFeedbackFilters,
  parseAdminGiftFilters,
  parseAdminRange,
  parseAdminReferralFilters,
  parseAdminReportFilters,
  parseAdminUserDetail,
  parseAdminUserFilters,
  parseAdminUserTab,
  parseAdminWaitlistFilters,
  parseRevenueRange,
  type RevenueRange,
  revenueRangeToParams,
} from "@/lib/admin/filters";

describe("parseAdminUserFilters", () => {
  it("has defaults for an empty URL", () => {
    expect(parseAdminUserFilters({})).toEqual({
      period: "30d",
      sort: "joined",
      dir: "desc",
      page: 1,
      pageSize: DEFAULT_PAGE_SIZE,
    });
  });

  it("reads every filter", () => {
    const filters = parseAdminUserFilters(
      new URLSearchParams({
        q: "  ada ",
        status: "banned",
        role: "admin",
        twoFactor: "off",
        joinedFrom: "2026-01-01",
        joinedTo: "2026-02-28",
        activeFrom: "2026-03-01",
        activeTo: "2026-03-31",
        neverActive: "1",
        period: "all",
        spendMin: "1.5",
        spendMax: "20",
        sort: "spend",
        dir: "asc",
        page: "3",
        pageSize: "50",
      }),
    );
    expect(filters).toEqual({
      q: "ada",
      status: "banned",
      role: "admin",
      twoFactor: "off",
      joinedFrom: "2026-01-01",
      joinedTo: "2026-02-28",
      activeFrom: "2026-03-01",
      activeTo: "2026-03-31",
      neverActive: true,
      period: "all",
      spendMin: 1_500_000_000,
      spendMax: 20_000_000_000,
      sort: "spend",
      dir: "asc",
      page: 3,
      pageSize: 50,
    });
  });

  it("drops what does not validate instead of failing", () => {
    const filters = parseAdminUserFilters({
      status: "root",
      role: "superuser",
      twoFactor: "maybe",
      joinedFrom: "2026-02-30",
      joinedTo: "yesterday",
      neverActive: "0",
      period: "forever",
      spendMin: "-5",
      spendMax: "1e9",
      sort: "password",
      dir: "sideways",
      page: "-2",
      pageSize: "abc",
      q: "   ",
    });
    expect(filters).toEqual({
      period: "30d",
      sort: "joined",
      dir: "desc",
      page: 1,
      pageSize: DEFAULT_PAGE_SIZE,
    });
  });

  it("caps the page size and the search length", () => {
    const filters = parseAdminUserFilters({
      pageSize: "100000",
      q: "x".repeat(500),
    });
    expect(filters.pageSize).toBe(MAX_PAGE_SIZE);
    expect(filters.q).toHaveLength(200);
  });

  it("takes the first of repeated params", () => {
    expect(
      parseAdminUserFilters({ sort: ["name", "spend"], dir: ["asc"] }),
    ).toMatchObject({ sort: "name", dir: "asc" });
    const params = new URLSearchParams("sort=email&sort=spend");
    expect(parseAdminUserFilters(params).sort).toBe("email");
  });

  it("keeps a search with LIKE wildcards literal (escaped at query time)", () => {
    expect(parseAdminUserFilters({ q: "50%_off\\" }).q).toBe("50%_off\\");
    expect(escapeLike("50%_off\\")).toBe("50\\%\\_off\\\\");
  });

  it("parses dollars to exact nano-dollars", () => {
    expect(parseAdminUserFilters({ spendMin: "0.000000001" }).spendMin).toBe(1);
    expect(parseAdminUserFilters({ spendMin: "999999.5" }).spendMin).toBe(
      999_999_500_000_000,
    );
    expect(
      parseAdminUserFilters({ spendMin: "1000000" }).spendMin,
    ).toBeUndefined();
  });
});

describe("parseAdminEventFilters", () => {
  it("reads the audit filters", () => {
    const id = "0193b2a4-0000-7000-8000-000000000001";
    expect(
      parseAdminEventFilters({
        action: "user.ban",
        actor: "cli",
        target: id,
        from: "2026-12-01",
        to: "2026-12-14",
      }),
    ).toEqual({
      action: "user.ban",
      actor: "cli",
      target: id,
      from: "2026-12-01",
      to: "2026-12-14",
      page: 1,
      pageSize: DEFAULT_PAGE_SIZE,
    });
  });

  it("drops bad values", () => {
    expect(
      parseAdminEventFilters({
        action: "DROP TABLE",
        actor: "root",
        target: "not-a-uuid",
      }),
    ).toEqual({ page: 1, pageSize: DEFAULT_PAGE_SIZE });
  });
});

describe("other params", () => {
  it("reads the detail page params", () => {
    expect(
      parseAdminUserDetail({ range: "7d", runs: "2", events: "x" }),
    ).toEqual({ range: "7d", runsPage: 2, eventsPage: 1 });
    expect(parseAdminRange({ range: "1y" })).toBe("30d");
    expect(parseAdminUserTab("runs")).toBe("runs");
    expect(parseAdminUserTab("credits")).toBe("credits");
    expect(parseAdminUserTab(["security", "runs"])).toBe("security");
    expect(parseAdminUserTab("admin")).toBe("usage");
    expect(parseAdminUserTab(undefined)).toBe("usage");
  });

  it("turns inclusive days into half-open bounds", () => {
    expect(dayBounds("2026-12-01", "2026-12-01")).toEqual({
      from: new Date("2026-12-01T00:00:00Z"),
      to: new Date("2026-12-02T00:00:00Z"),
    });
    expect(dayBounds(undefined, undefined)).toEqual({ from: null, to: null });
  });
});

describe("filters to URL params", () => {
  it("round-trips every users filter", () => {
    const query = new URLSearchParams({
      q: "ada 50%",
      status: "banned",
      role: "user",
      twoFactor: "on",
      joinedFrom: "2026-01-01",
      joinedTo: "2026-02-28",
      activeFrom: "2026-03-01",
      activeTo: "2026-03-31",
      neverActive: "1",
      period: "all",
      spendMin: "0.000000001",
      spendMax: "20.5",
      sort: "spend",
      dir: "asc",
      page: "3",
      pageSize: "50",
    });
    const filters = parseAdminUserFilters(query);
    const params = adminUserFiltersToParams(filters);
    expect(Object.fromEntries(params)).toEqual(Object.fromEntries(query));
    expect(parseAdminUserFilters(params)).toEqual(filters);
  });

  it("leaves defaults out of the URL", () => {
    expect(adminUserFiltersToParams(parseAdminUserFilters({})).toString()).toBe(
      "",
    );
    expect(
      adminUserFiltersToParams(
        parseAdminUserFilters({ dir: "asc" }),
      ).toString(),
    ).toBe("sort=joined&dir=asc");
  });

  it("takes the page's default order when the URL has none", () => {
    const byUsage = { sort: "spend", dir: "desc" } as const;
    const filters = parseAdminUserFilters({}, byUsage);
    expect(filters).toMatchObject({ sort: "spend", dir: "desc" });
    expect(adminUserFiltersToParams(filters, byUsage).toString()).toBe("");
    expect(parseAdminUserFilters({ sort: "bogus" }, byUsage).sort).toBe(
      "spend",
    );
    const joined = parseAdminUserFilters({ sort: "joined" }, byUsage);
    expect(joined).toMatchObject({ sort: "joined", dir: "desc" });
    expect(adminUserFiltersToParams(joined, byUsage).toString()).toBe(
      "sort=joined&dir=desc",
    );
  });

  it("round-trips the audit filters", () => {
    const id = "0193b2a4-0000-7000-8000-000000000001";
    const query = new URLSearchParams({
      action: "user.ban",
      actor: id,
      target: id,
      from: "2026-12-01",
      to: "2026-12-14",
      page: "2",
    });
    const params = adminEventFiltersToParams(parseAdminEventFilters(query));
    expect(params.toString()).toBe(query.toString());
    expect(
      adminEventFiltersToParams(parseAdminEventFilters({})).toString(),
    ).toBe("");
    // The credit actions (underscores and dots) survive the round trip.
    for (const action of [
      "user.credit_adjust",
      "settings.credit_markup",
      "settings.signup_credits",
    ]) {
      const one = new URLSearchParams({ action });
      expect(
        adminEventFiltersToParams(parseAdminEventFilters(one)).toString(),
      ).toBe(one.toString());
    }
  });

  it("round-trips the chat actions", () => {
    for (const action of ["chat.list", "chat.view"]) {
      const one = new URLSearchParams({ action });
      expect(
        adminEventFiltersToParams(parseAdminEventFilters(one)).toString(),
      ).toBe(one.toString());
    }
  });
});

describe("a user's chats", () => {
  it("reads and round-trips the list page", () => {
    expect(parseAdminChatList({})).toEqual({ page: 1 });
    expect(adminChatListToParams(parseAdminChatList({})).toString()).toBe("");
    const query = new URLSearchParams({ page: "7" });
    expect(parseAdminChatList(query)).toEqual({ page: 7 });
    expect(adminChatListToParams(parseAdminChatList(query)).toString()).toBe(
      query.toString(),
    );
    for (const bad of ["0", "-2", "x", "1.5", "100001"]) {
      expect(parseAdminChatList({ page: bad })).toEqual({ page: 1 });
    }
  });

  it("reads and round-trips the message of a chat view", () => {
    const id = "0193b2a4-0000-7000-8000-00000000abcd";
    expect(parseAdminChatView({})).toEqual({});
    expect(adminChatViewToParams(parseAdminChatView({})).toString()).toBe("");
    const query = new URLSearchParams({ message: id });
    expect(parseAdminChatView(query)).toEqual({ message: id });
    expect(adminChatViewToParams(parseAdminChatView(query)).toString()).toBe(
      query.toString(),
    );
    // Uppercase is the same message; the URL written back is lowercase.
    expect(parseAdminChatView({ message: id.toUpperCase() })).toEqual({
      message: id,
    });
    for (const bad of ["x", "", `${id}x`, "1 or 1=1", ["a", "b"]]) {
      expect(parseAdminChatView({ message: bad })).toEqual({});
    }
    // Unknown keys are ignored.
    expect(parseAdminChatView({ message: id, tab: "runs" })).toEqual({
      message: id,
    });
  });
});

describe("the feedback list", () => {
  const user = "0193b2a4-0000-7000-8000-00000000000a";

  it("has defaults for an empty URL and writes nothing back", () => {
    expect(parseAdminFeedbackFilters({})).toEqual({
      page: 1,
      pageSize: DEFAULT_PAGE_SIZE,
    });
    expect(
      adminFeedbackFiltersToParams(parseAdminFeedbackFilters({})).toString(),
    ).toBe("");
  });

  it("reads every filter", () => {
    expect(
      parseAdminFeedbackFilters(
        new URLSearchParams({
          rating: "down",
          note: "1",
          q: "  ada  ",
          user: user.toUpperCase(),
          page: "3",
          pageSize: "50",
        }),
      ),
    ).toEqual({
      rating: "down",
      note: true,
      q: "ada",
      user,
      page: 3,
      pageSize: 50,
    });
  });

  it("drops what does not validate", () => {
    expect(
      parseAdminFeedbackFilters({
        rating: "meh",
        note: "maybe",
        q: "   ",
        user: "1 or 1=1",
        page: "-2",
        pageSize: "x",
      }),
    ).toEqual({ page: 1, pageSize: DEFAULT_PAGE_SIZE });
    expect(parseAdminFeedbackFilters({ q: "x".repeat(500) }).q).toHaveLength(
      200,
    );
    expect(parseAdminFeedbackFilters({ pageSize: "1000" }).pageSize).toBe(
      MAX_PAGE_SIZE,
    );
  });

  it("round-trips every filter", () => {
    const cases = [
      { rating: "up", page: 1, pageSize: DEFAULT_PAGE_SIZE },
      { rating: "down", note: true, page: 2, pageSize: 100 },
      { q: "100%_off\\", page: 1, pageSize: 25 },
      { user, note: true, page: 7, pageSize: 50 },
      {
        rating: "up",
        note: true,
        q: "Ada Lovelace",
        user,
        page: 4,
        pageSize: 100,
      },
    ] as const;
    for (const filters of cases) {
      const params = adminFeedbackFiltersToParams(filters);
      expect(parseAdminFeedbackFilters(params)).toEqual(filters);
      // And the URL itself is stable.
      expect(
        adminFeedbackFiltersToParams(
          parseAdminFeedbackFilters(params),
        ).toString(),
      ).toBe(params.toString());
    }
  });
});

describe("reported links", () => {
  it("shows the open ones for an empty or unknown status", () => {
    const open = { status: "open", page: 1, pageSize: DEFAULT_PAGE_SIZE };
    expect(parseAdminReportFilters({})).toEqual(open);
    expect(parseAdminReportFilters({ status: "x", page: "0" })).toEqual(open);
    expect(
      adminReportFiltersToParams(parseAdminReportFilters({})).toString(),
    ).toBe("");
  });

  it("round-trips every filter", () => {
    for (const status of ["open", "removed", "dismissed"] as const) {
      const filters = { status, page: 3, pageSize: 50 };
      expect(
        parseAdminReportFilters(adminReportFiltersToParams(filters)),
      ).toEqual(filters);
    }
  });
});

describe("the waitlist", () => {
  it("shows the people waiting for an empty URL and writes nothing back", () => {
    expect(parseAdminWaitlistFilters({})).toEqual({
      status: "waiting",
      page: 1,
      pageSize: DEFAULT_PAGE_SIZE,
    });
    expect(
      adminWaitlistFiltersToParams(parseAdminWaitlistFilters({})).toString(),
    ).toBe("");
  });

  it("drops what does not validate", () => {
    expect(
      parseAdminWaitlistFilters({
        status: "banned",
        q: "   ",
        page: "0",
        pageSize: "-1",
      }),
    ).toEqual({ status: "waiting", page: 1, pageSize: DEFAULT_PAGE_SIZE });
    expect(parseAdminWaitlistFilters({ q: "x".repeat(500) }).q).toHaveLength(
      200,
    );
  });

  it("round-trips every filter", () => {
    const cases = [
      { status: "waiting", page: 1, pageSize: DEFAULT_PAGE_SIZE },
      { status: "invited", page: 2, pageSize: 50 },
      { status: "joined", q: "ada@example.com", page: 1, pageSize: 100 },
      { status: "waiting", q: "100%_off\\", page: 9, pageSize: 25 },
    ] as const;
    for (const filters of cases) {
      const params = adminWaitlistFiltersToParams(filters);
      expect(parseAdminWaitlistFilters(params)).toEqual(filters);
      expect(
        adminWaitlistFiltersToParams(
          parseAdminWaitlistFilters(params),
        ).toString(),
      ).toBe(params.toString());
    }
  });
});

describe("parseRevenueRange", () => {
  it("is the last 12 months by default and for anything it cannot read", () => {
    for (const input of [
      {},
      { range: "7y" },
      { from: "2026-02-30", to: "2026-03-01" },
      { from: "2026-03-01" },
      // Backwards: not a range.
      { from: "2026-03-02", to: "2026-03-01" },
    ]) {
      expect(parseRevenueRange(input)).toEqual({ preset: "12m" });
    }
  });

  it("reads a preset, and days in order over a preset", () => {
    expect(parseRevenueRange({ range: "ytd" })).toEqual({ preset: "ytd" });
    expect(
      parseRevenueRange({ range: "90d", from: "2026-01-01", to: "2026-01-01" }),
    ).toEqual({ from: "2026-01-01", to: "2026-01-01" });
  });

  it("round-trips through the URL", () => {
    const ranges: RevenueRange[] = [
      { preset: "12m" },
      { preset: "30d" },
      { preset: "90d" },
      { preset: "ytd" },
      { preset: "all" },
      { from: "2025-11-03", to: "2026-02-14" },
    ];
    for (const range of ranges) {
      expect(parseRevenueRange(revenueRangeToParams(range))).toEqual(range);
    }
    // The default leaves the URL clean.
    expect(revenueRangeToParams({ preset: "12m" }).toString()).toBe("");
  });
});

describe("referrals", () => {
  it("round-trips through the URL, and drops what it does not know", () => {
    for (const filters of [
      { page: 1, pageSize: 25 },
      { status: "review", page: 3, pageSize: 50 },
    ] as const) {
      expect(
        parseAdminReferralFilters(adminReferralFiltersToParams(filters)),
      ).toEqual(filters);
    }
    expect(parseAdminReferralFilters({ status: "nope", page: "-1" })).toEqual({
      page: 1,
      pageSize: 25,
    });
  });
});

describe("gift filters", () => {
  it.each([
    { page: 1, pageSize: DEFAULT_PAGE_SIZE },
    { q: "Spring launch", page: 3, pageSize: 50 },
  ])("round-trips %j", (filters) => {
    expect(parseAdminGiftFilters(adminGiftFiltersToParams(filters))).toEqual(
      filters,
    );
  });

  it("drops what does not validate", () => {
    expect(parseAdminGiftFilters({ q: "  ", page: "x" })).toEqual({
      page: 1,
      pageSize: DEFAULT_PAGE_SIZE,
    });
  });
});

describe("cancellation answers", () => {
  it("reads its own page, beside the revenue range", () => {
    expect(
      parseAdminCancellationsPage({ range: "90d", cancellations: "3" }),
    ).toBe(3);
    for (const cancellations of [undefined, "0", "-1", "x"]) {
      expect(parseAdminCancellationsPage({ cancellations })).toBe(1);
    }
  });
});
