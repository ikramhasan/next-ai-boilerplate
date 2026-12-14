import { describe, expect, it } from "vitest";
import { adminStatus, isBanActive } from "@/lib/auth/admin-status";

const full = {
  inAdminTable: true,
  emailVerified: true,
  twoFactorEnabled: true,
  banned: false,
};

describe("adminStatus", () => {
  it("needs a grant, a verified email, no ban and two-factor", () => {
    expect(adminStatus(full)).toEqual({
      isAdmin: true,
      adminNeedsTwoFactor: false,
    });
  });

  it("gives nothing without a grant, whatever else is true", () => {
    expect(adminStatus({ ...full, inAdminTable: false })).toEqual({
      isAdmin: false,
      adminNeedsTwoFactor: false,
    });
  });

  it("gives nothing to an unverified or banned grantee", () => {
    for (const facts of [
      { ...full, emailVerified: false },
      { ...full, banned: true },
      { ...full, banned: true, twoFactorEnabled: false },
      { ...full, emailVerified: false, twoFactorEnabled: false },
    ]) {
      expect(adminStatus(facts)).toEqual({
        isAdmin: false,
        adminNeedsTwoFactor: false,
      });
    }
  });

  it("tells a grantee without two-factor to turn it on, with no power", () => {
    expect(adminStatus({ ...full, twoFactorEnabled: false })).toEqual({
      isAdmin: false,
      adminNeedsTwoFactor: true,
    });
  });

  it("checks every combination: power only when all four hold", () => {
    for (let mask = 0; mask < 16; mask++) {
      const facts = {
        inAdminTable: Boolean(mask & 1),
        emailVerified: Boolean(mask & 2),
        twoFactorEnabled: Boolean(mask & 4),
        banned: Boolean(mask & 8),
      };
      const status = adminStatus(facts);
      expect(status.isAdmin).toBe(mask === 7);
      expect(status.isAdmin && status.adminNeedsTwoFactor).toBe(false);
    }
  });
});

describe("isBanActive", () => {
  const now = new Date("2026-12-14T12:00:00Z");

  it("has no ban without a row", () => {
    expect(isBanActive(null, now)).toBe(false);
    expect(isBanActive(undefined, now)).toBe(false);
  });

  it("keeps a ban without an end", () => {
    expect(isBanActive({ expiresAt: null }, now)).toBe(true);
  });

  it("ends a ban when it expires", () => {
    expect(
      isBanActive({ expiresAt: new Date("2026-12-14T12:00:01Z") }, now),
    ).toBe(true);
    expect(isBanActive({ expiresAt: now }, now)).toBe(false);
    expect(
      isBanActive({ expiresAt: new Date("2026-12-13T12:00:00Z") }, now),
    ).toBe(false);
  });
});
