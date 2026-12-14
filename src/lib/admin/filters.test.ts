import { describe, expect, it } from "vitest";
import {
  adminEventFiltersToParams,
  adminUserFiltersToParams,
  DEFAULT_PAGE_SIZE,
  dayBounds,
  escapeLike,
  MAX_PAGE_SIZE,
  parseAdminEventFilters,
  parseAdminRange,
  parseAdminUserDetail,
  parseAdminUserFilters,
  parseAdminUserTab,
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
        customLimit: "true",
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
      customLimit: true,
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
      customLimit: "1",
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
});
