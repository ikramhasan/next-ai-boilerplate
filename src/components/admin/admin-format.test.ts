import { describe, expect, it } from "vitest";
import {
  describeUserAgent,
  formatDateTime,
  formatDelta,
  formatDuration,
  formatMarkup,
  formatPercent,
  formatRelative,
  initialsOf,
} from "./admin-format";

const NOW = new Date("2026-12-14T12:00:00Z");

describe("formatRelative", () => {
  it("says how long ago, in the biggest whole unit", () => {
    expect(formatRelative(new Date("2026-12-14T11:59:30Z"), NOW)).toBe(
      "just now",
    );
    expect(formatRelative(new Date("2026-12-14T11:55:00Z"), NOW)).toBe(
      "5 minutes ago",
    );
    expect(formatRelative(new Date("2026-12-13T11:00:00Z"), NOW)).toBe(
      "yesterday",
    );
    expect(formatRelative(new Date("2026-10-01T00:00:00Z"), NOW)).toBe(
      "2 months ago",
    );
    expect(formatRelative(new Date("2026-12-17T12:00:00Z"), NOW)).toBe(
      "in 3 days",
    );
  });
});

describe("formatDateTime", () => {
  it("is UTC with a 24-hour clock", () => {
    expect(formatDateTime("2026-12-14T17:40:00Z")).toBe(
      "Dec 14, 2026, 17:40 UTC",
    );
  });
});

describe("formatDuration", () => {
  it("picks a unit", () => {
    expect(formatDuration(850)).toBe("850 ms");
    expect(formatDuration(4200)).toBe("4.2 s");
    expect(formatDuration(42_000)).toBe("42 s");
    expect(formatDuration(185_000)).toBe("3 min 5 s");
    expect(formatDuration(3_720_000)).toBe("1 h 2 min");
    expect(formatDuration(null)).toBe("—");
  });
});

describe("formatDelta", () => {
  it("compares with the previous period", () => {
    expect(formatDelta(12, 10)).toEqual({ label: "+20%", tone: "up" });
    expect(formatDelta(8, 10)).toEqual({ label: "−20%", tone: "down" });
    expect(formatDelta(5, 5)).toEqual({ label: "0%", tone: "flat" });
    expect(formatDelta(0, 0)).toEqual({ label: "0%", tone: "flat" });
    expect(formatDelta(3, 0)).toEqual({ label: "New", tone: "new" });
    expect(formatDelta(1001, 1000)).toEqual({ label: "+<1%", tone: "up" });
    expect(formatDelta(95, 10)).toEqual({ label: "+850%", tone: "up" });
    expect(formatDelta(318, 30)).toEqual({ label: "10×", tone: "up" });
    expect(formatDelta(50_000, 1)).toEqual({ label: ">999×", tone: "up" });
  });

  it("never stacks a sign on a bound, and reads sensibly going down", () => {
    expect(formatDelta(Number.MAX_SAFE_INTEGER, 1).label).toBe(">999×");
    expect(formatDelta(0, 10)).toEqual({ label: "−100%", tone: "down" });
    expect(formatDelta(999, 1000)).toEqual({ label: "−<1%", tone: "down" });
    expect(formatDelta(1, 1_000_000)).toEqual({ label: "−100%", tone: "down" });
    expect(formatDelta(0, 0)).toEqual({ label: "0%", tone: "flat" });
    for (const [current, previous] of [
      [10_000, 3],
      [5, 0],
      [0, 7],
    ] as const) {
      expect(formatDelta(current, previous).label).not.toMatch(/^[+−][<>]9/);
    }
  });
});

describe("formatPercent", () => {
  it("handles no data", () => {
    expect(formatPercent(0.125)).toBe("12.5%");
    expect(formatPercent(null)).toBe("—");
  });
});

describe("initialsOf", () => {
  it("uses the first and last word, skipping suffixes", () => {
    expect(initialsOf("Ada Lovelace")).toBe("AL");
    expect(initialsOf("Aleksandra Wiśniewska-Kowalczyk")).toBe("AW");
    expect(initialsOf("Thurston Howell III")).toBe("TH");
    expect(initialsOf("Jo")).toBe("J");
  });

  it("keeps graphemes whole and falls back", () => {
    expect(initialsOf("🦄 Unicorn")).toBe("🦄U");
    expect(initialsOf("Émile Zola")).toBe("ÉZ");
    expect(initialsOf("   ", "zed@example.com")).toBe("Z");
    expect(initialsOf("")).toBe("?");
  });
});

describe("describeUserAgent", () => {
  it("names the browser and the system", () => {
    expect(
      describeUserAgent(
        "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/130.0.0.0 Safari/537.36",
      ),
    ).toBe("Chrome on macOS");
    expect(
      describeUserAgent(
        "Mozilla/5.0 (iPhone; CPU iPhone OS 18_0 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.0 Mobile/15E148 Safari/604.1",
      ),
    ).toBe("Safari on iPhone");
    expect(describeUserAgent("curl/8.5.0")).toBe("curl");
    expect(describeUserAgent(null)).toBe("Unknown device");
  });
});

describe("formatMarkup", () => {
  it("shows basis points as a percentage", () => {
    expect(formatMarkup(7500)).toBe("75%");
    expect(formatMarkup(1250)).toBe("12.5%");
    expect(formatMarkup(1)).toBe("0.01%");
    expect(formatMarkup(0)).toBe("0%");
    expect(formatMarkup(100_000)).toBe("1,000%");
  });
});
