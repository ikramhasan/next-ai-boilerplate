import { describe, expect, it } from "vitest";
import {
  normalizeReferralCode,
  referralCodeOfCookies,
  referralCodeOfPath,
} from "./code";

describe("normalizeReferralCode", () => {
  it("takes a code however it is typed", () => {
    expect(normalizeReferralCode(" k7m2-9qxr ")).toBe("K7M29QXR");
    expect(normalizeReferralCode("K7M2 9QXR")).toBe("K7M29QXR");
  });

  it.each([null, 7, "", "K7M29QX", "K7M29QXRR", "K7M29QXO", "K7M29QX<"])(
    "refuses %j",
    (value) => {
      expect(normalizeReferralCode(value)).toBeNull();
    },
  );
});

it("reads the code from an invite link's path only", () => {
  expect(referralCodeOfPath("/i/k7m29qxr")).toBe("K7M29QXR");
  expect(referralCodeOfPath("/i/k7m29qxr/more")).toBeNull();
  expect(referralCodeOfPath("/chat/k7m29qxr")).toBeNull();
});

it("reads the code from cookies, and nothing that is not one", () => {
  expect(referralCodeOfCookies("a=b; app.invite=K7M29QXR; c=d")).toBe(
    "K7M29QXR",
  );
  expect(referralCodeOfCookies("app.invite=<script>")).toBeNull();
  expect(referralCodeOfCookies("xapp.invite=K7M29QXR")).toBeNull();
  expect(referralCodeOfCookies(null)).toBeNull();
});
