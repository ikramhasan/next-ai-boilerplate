import { createTranslator } from "next-intl";
import { describe, expect, it } from "vitest";
import { MESSAGES } from "@/i18n/messages";
import { MICRO_CREDITS_PER_CREDIT } from "@/lib/ai/limits";
import {
  type CreditMeterBalance,
  isCreditMeterShort,
  readCreditMeter as read,
} from "./meter-state";

const en = createTranslator({
  locale: "en",
  messages: MESSAGES.en,
  namespace: "shell.creditMeter",
});

const readCreditMeter = (
  value: CreditMeterBalance,
  options: { unlimited?: boolean; linkChars?: number } = {},
) => read(value, { ...options, locale: "en", t: en });

const c = (credits: number) => credits * MICRO_CREDITS_PER_CREDIT;
const balance = (granted: number, used: number) => ({
  grantedMicros: c(granted),
  usedMicros: c(used),
  remainingMicros: c(granted - used),
});

describe("readCreditMeter", () => {
  it("shows what is left while there is plenty", () => {
    expect(readCreditMeter(balance(500, 320))).toEqual({
      level: "normal",
      ratio: 0.64,
      status: "180 left",
      figures: "320 of 500 credits used",
      summary: "320 of 500 credits used, 180 left.",
    });
    expect(readCreditMeter(balance(500, 0))).toMatchObject({
      level: "normal",
      ratio: 0,
      status: "500 left",
    });
  });

  it("warns in words from 80% used", () => {
    expect(readCreditMeter(balance(500, 399.99)).level).toBe("normal");
    expect(readCreditMeter(balance(500, 400))).toMatchObject({
      level: "low",
      ratio: 0.8,
      status: "Running low",
      figures: "100 of 500 credits left",
    });
  });

  it("is out of credits at zero and when overdrawn, with the bar clamped", () => {
    expect(readCreditMeter(balance(500, 500))).toMatchObject({
      level: "exhausted",
      ratio: 1,
      status: "Out of credits",
      figures: "500 of 500 credits used",
    });
    expect(readCreditMeter(balance(500, 512.4))).toMatchObject({
      level: "exhausted",
      ratio: 1,
      figures: "512 of 500 credits used",
    });
  });

  it("says so when the plan grants nothing", () => {
    expect(readCreditMeter(balance(0, 0))).toMatchObject({
      level: "empty",
      ratio: 0,
      status: "No credits",
    });
  });

  it("never shows a limit to someone who is not limited", () => {
    const reading = readCreditMeter(balance(500, 812), { unlimited: true });
    expect(reading).toMatchObject({
      level: "unlimited",
      ratio: 0,
      status: "Not limited",
      figures: "812 credits used",
    });
    expect(reading.summary).not.toContain("500");
  });

  it("keeps very large figures on one line", () => {
    const reading = readCreditMeter(balance(50_000_000, 12_345_678));
    expect(reading.figures).toBe("12,345,678 of 50,000,000 used");
    expect(reading.status).toBe("37,654,322 left");
  });

  it("shows tiny amounts without rounding them to zero", () => {
    expect(
      readCreditMeter({
        grantedMicros: c(500),
        usedMicros: 4,
        remainingMicros: c(500) - 4,
      }).figures,
    ).toBe("<0.01 of 500 credits used");
  });

  it("speaks Bengali with Bengali digits", () => {
    const bn = createTranslator({
      locale: "bn",
      messages: MESSAGES.bn,
      namespace: "shell.creditMeter",
    });
    const reading = read(balance(500, 320), { locale: "bn", t: bn });
    expect(reading.status).toBe("১৮০ বাকি");
    expect(reading.summary).toContain("৩২০");
  });
});

describe("the figures beside a link", () => {
  it("stay whole beside a short link and shorten beside a longer one", () => {
    expect(
      readCreditMeter(balance(500, 0), { linkChars: "Upgrade".length }).figures,
    ).toBe("0 of 500 credits used");
    expect(
      readCreditMeter(balance(2500, 2100), { linkChars: "Buy credits".length })
        .figures,
    ).toBe("400 of 2,500 left");
    expect(readCreditMeter(balance(2500, 2100)).figures).toBe(
      "400 of 2,500 credits left",
    );
  });
});

describe("isCreditMeterShort", () => {
  it("is true from 80% used, at zero and overdrawn, and not before", () => {
    expect(isCreditMeterShort(balance(2500, 1999))).toBe(false);
    expect(isCreditMeterShort(balance(2500, 2000))).toBe(true);
    expect(isCreditMeterShort(balance(2500, 2500))).toBe(true);
    expect(isCreditMeterShort(balance(2500, 2600))).toBe(true);
    expect(isCreditMeterShort(balance(0, 0))).toBe(true);
  });
});
