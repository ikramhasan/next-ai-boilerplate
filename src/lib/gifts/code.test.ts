import { describe, expect, it } from "vitest";
import {
  formatGiftCode,
  giftCodeOfPath,
  giftPath,
  normalizeGiftCode,
} from "./code";

const CODE = "K7M29QXRABCD2345";

describe("gift codes", () => {
  it("reads a code however it is typed", () => {
    expect(normalizeGiftCode(" k7m2-9qxr abcd-2345 ")).toBe(CODE);
    expect(normalizeGiftCode(CODE)).toBe(CODE);
  });

  it.each([
    "",
    "K7M29QXR",
    `${CODE}2`,
    "K7M29QXRABCD234O",
    "K7M29QXRABCD234!",
    " ".repeat(100),
    null,
    16,
  ])("refuses %j", (value) => {
    expect(normalizeGiftCode(value)).toBeNull();
  });

  it("goes through a link and back", () => {
    expect(formatGiftCode(CODE)).toBe("K7M2-9QXR-ABCD-2345");
    expect(giftCodeOfPath(giftPath(CODE))).toBe(CODE);
    expect(giftCodeOfPath(`/i/${CODE}`)).toBeNull();
    expect(giftCodeOfPath("/redeem/nope")).toBeNull();
  });
});
