import { describe, expect, it } from "vitest";
import { calendarDay, groupChats, groupKeyOf, isTimeZone } from "./group-chats";

const NOW = new Date("2026-12-14T10:00:00Z");

function at(iso: string, pinned = false) {
  return { pinned, lastMessageAt: iso };
}

describe("groupKeyOf", () => {
  it("puts pinned chats first, whatever their age", () => {
    expect(groupKeyOf(at("2020-01-01T00:00:00Z", true), NOW, "UTC")).toBe(
      "pinned",
    );
  });

  it("buckets by calendar day in the user's zone", () => {
    expect(groupKeyOf(at("2026-12-14T00:30:00Z"), NOW, "UTC")).toBe("today");
    expect(groupKeyOf(at("2026-12-13T23:30:00Z"), NOW, "UTC")).toBe(
      "yesterday",
    );
    expect(groupKeyOf(at("2026-12-08T12:00:00Z"), NOW, "UTC")).toBe("week");
    expect(groupKeyOf(at("2026-11-20T12:00:00Z"), NOW, "UTC")).toBe("month");
    expect(groupKeyOf(at("2026-10-01T12:00:00Z"), NOW, "UTC")).toBe("older");
  });

  it("uses the zone's midnight, not UTC's", () => {
    // 23:30 UTC on the 13th is already the 14th in Dhaka (UTC+6).
    expect(groupKeyOf(at("2026-12-13T23:30:00Z"), NOW, "Asia/Dhaka")).toBe(
      "today",
    );
  });

  it("treats a message from the future (clock skew) as today", () => {
    expect(groupKeyOf(at("2026-12-15T10:00:00Z"), NOW, "UTC")).toBe("today");
  });
});

describe("groupChats", () => {
  it("keeps the order inside groups and the group order", () => {
    const items = [
      { id: "a", ...at("2026-12-14T09:00:00Z", true) },
      { id: "b", ...at("2026-12-14T08:00:00Z") },
      { id: "c", ...at("2026-12-01T08:00:00Z") },
      { id: "d", ...at("2026-12-14T07:00:00Z") },
    ];
    const groups = groupChats(items, NOW, "UTC");
    expect(groups.map((group) => group.key)).toEqual([
      "pinned",
      "today",
      "month",
    ]);
    expect(groups[1]?.items.map((item) => item.id)).toEqual(["b", "d"]);
  });
});

describe("time zones", () => {
  it("accepts real zones and refuses junk", () => {
    expect(isTimeZone("Europe/Berlin")).toBe(true);
    expect(isTimeZone("Not/AZone")).toBe(false);
    expect(isTimeZone(undefined)).toBe(false);
  });

  it("falls back to UTC for an unknown zone instead of throwing", () => {
    expect(calendarDay(NOW, "Not/AZone")).toBe(calendarDay(NOW, "UTC"));
  });
});
