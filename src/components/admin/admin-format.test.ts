import { createTranslator } from "next-intl";
import { describe, expect, it } from "vitest";
import { MESSAGES } from "@/i18n/messages";
import {
  describeUserAgent,
  formatDateTime,
  formatDelta,
  formatDuration,
  formatMarkup,
  formatPercent,
  formatRelative,
  initialsOf,
  toAsciiDigits,
} from "./admin-format";

const t = createTranslator({
  locale: "en",
  messages: MESSAGES.en,
  namespace: "admin.format",
});
const tBn = createTranslator({
  locale: "bn",
  messages: MESSAGES.bn,
  namespace: "admin.format",
});

const NOW = new Date("2026-12-14T12:00:00Z");

describe("formatRelative", () => {
  it("says how long ago, in the biggest whole unit", () => {
    expect(formatRelative(new Date("2026-12-14T11:59:30Z"), NOW, "en", t)).toBe(
      "just now",
    );
    expect(formatRelative(new Date("2026-12-14T11:55:00Z"), NOW, "en", t)).toBe(
      "5 minutes ago",
    );
    expect(formatRelative(new Date("2026-12-13T11:00:00Z"), NOW, "en", t)).toBe(
      "yesterday",
    );
    expect(formatRelative(new Date("2026-10-01T00:00:00Z"), NOW, "en", t)).toBe(
      "2 months ago",
    );
    expect(formatRelative(new Date("2026-12-17T12:00:00Z"), NOW, "en", t)).toBe(
      "in 3 days",
    );
  });
});

describe("formatDateTime", () => {
  it("is UTC with a 24-hour clock", () => {
    expect(formatDateTime("2026-12-14T17:40:00Z", "en", t)).toBe(
      "Dec 14, 2026, 17:40 UTC",
    );
  });
});

describe("formatDuration", () => {
  it("picks a unit", () => {
    expect(formatDuration(850, "en", t)).toBe("850 ms");
    expect(formatDuration(4200, "en", t)).toBe("4.2 s");
    expect(formatDuration(42_000, "en", t)).toBe("42 s");
    expect(formatDuration(185_000, "en", t)).toBe("3 min 5 s");
    expect(formatDuration(3_720_000, "en", t)).toBe("1 h 2 min");
    expect(formatDuration(null, "en", t)).toBe("—");
  });
});

describe("formatDelta", () => {
  it("compares with the previous period", () => {
    expect(formatDelta(12, 10, "en", t)).toMatchObject({
      label: "+20%",
      tone: "up",
    });
    expect(formatDelta(8, 10, "en", t)).toMatchObject({
      label: "−20%",
      tone: "down",
    });
    expect(formatDelta(5, 5, "en", t)).toMatchObject({
      label: "0%",
      tone: "flat",
    });
    expect(formatDelta(0, 0, "en", t)).toMatchObject({
      label: "0%",
      tone: "flat",
    });
    expect(formatDelta(3, 0, "en", t)).toMatchObject({
      label: "New",
      tone: "new",
    });
    expect(formatDelta(1001, 1000, "en", t)).toMatchObject({
      label: "+<1%",
      tone: "up",
    });
    expect(formatDelta(95, 10, "en", t)).toMatchObject({
      label: "+850%",
      tone: "up",
    });
    expect(formatDelta(318, 30, "en", t)).toMatchObject({
      label: "10×",
      tone: "up",
    });
    expect(formatDelta(50_000, 1, "en", t)).toMatchObject({
      label: ">999×",
      tone: "up",
    });
  });

  it("never stacks a sign on a bound, and reads sensibly going down", () => {
    expect(formatDelta(Number.MAX_SAFE_INTEGER, 1, "en", t).label).toBe(
      ">999×",
    );
    expect(formatDelta(0, 10, "en", t)).toMatchObject({
      label: "−100%",
      tone: "down",
    });
    expect(formatDelta(999, 1000, "en", t)).toMatchObject({
      label: "−<1%",
      tone: "down",
    });
    expect(formatDelta(1, 1_000_000, "en", t)).toMatchObject({
      label: "−100%",
      tone: "down",
    });
    expect(formatDelta(0, 0, "en", t)).toMatchObject({
      label: "0%",
      tone: "flat",
    });
    for (const [current, previous] of [
      [10_000, 3],
      [5, 0],
      [0, 7],
    ] as const) {
      expect(formatDelta(current, previous, "en", t).label).not.toMatch(
        /^[+−][<>]9/,
      );
    }
  });
});

describe("formatPercent", () => {
  it("handles no data", () => {
    expect(formatPercent(0.125, "en")).toBe("12.5%");
    expect(formatPercent(null, "en")).toBe("—");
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
        t,
      ),
    ).toBe("Chrome on macOS");
    expect(
      describeUserAgent(
        "Mozilla/5.0 (iPhone; CPU iPhone OS 18_0 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.0 Mobile/15E148 Safari/604.1",
        t,
      ),
    ).toBe("Safari on iPhone");
    expect(describeUserAgent("curl/8.5.0", t)).toBe("curl");
    expect(describeUserAgent(null, t)).toBe("Unknown device");
  });
});

describe("formatMarkup", () => {
  it("shows basis points as a percentage", () => {
    expect(formatMarkup(7500, "en")).toBe("75%");
    expect(formatMarkup(1250, "en")).toBe("12.5%");
    expect(formatMarkup(1, "en")).toBe("0.01%");
    expect(formatMarkup(0, "en")).toBe("0%");
    expect(formatMarkup(100_000, "en")).toBe("1,000%");
  });
});

describe("in Bengali", () => {
  it("writes Bengali digits and words", () => {
    expect(formatMarkup(1250, "bn")).toBe("১২.৫%");
    expect(
      formatRelative(new Date("2026-12-14T11:59:30Z"), NOW, "bn", tBn),
    ).toBe("এইমাত্র");
    expect(formatDelta(12, 10, "bn", tBn)).toMatchObject({
      label: "+২০%",
      tone: "up",
    });
    expect(formatDuration(4200, "bn", tBn)).toBe("৪.২ সে.");
  });

  it("reads Bengali digits typed into a field", () => {
    expect(toAsciiDigits("১২.৫")).toBe("12.5");
    expect(toAsciiDigits("$২৫")).toBe("$25");
  });
});
