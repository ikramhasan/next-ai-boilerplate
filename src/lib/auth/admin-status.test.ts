import { describe, expect, it } from "vitest";
import {
  ADMIN_ENROLMENT_WINDOW_MS,
  ADMIN_VERIFICATION_WINDOW_MS,
  adminAreaStatus,
  adminStatus,
  isBanActive,
  passkeyChangeRule,
} from "@/lib/auth/admin-status";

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

describe("adminAreaStatus", () => {
  const now = Date.parse("2026-12-21T12:00:00Z");
  const at = (offsetMs: number) => new Date(now + offsetMs);

  it("asks for a passkey first when the admin has none", () => {
    expect(adminAreaStatus({ hasPasskey: false, verifiedAt: at(0) }, now)).toBe(
      "needs-passkey",
    );
    expect(adminAreaStatus({ hasPasskey: false, verifiedAt: null }, now)).toBe(
      "needs-passkey",
    );
  });

  it("asks for a check when the session has none", () => {
    expect(adminAreaStatus({ hasPasskey: true, verifiedAt: null }, now)).toBe(
      "needs-verification",
    );
  });

  it("stays open for 15 minutes from the check, and no longer", () => {
    const open = { hasPasskey: true };
    expect(adminAreaStatus({ ...open, verifiedAt: at(0) }, now)).toBe("open");
    expect(
      adminAreaStatus(
        { ...open, verifiedAt: at(-ADMIN_VERIFICATION_WINDOW_MS + 1) },
        now,
      ),
    ).toBe("open");
    expect(
      adminAreaStatus(
        { ...open, verifiedAt: at(-ADMIN_VERIFICATION_WINDOW_MS) },
        now,
      ),
    ).toBe("needs-verification");
  });

  it("refuses a check stamped in the future beyond clock skew", () => {
    const open = { hasPasskey: true };
    expect(adminAreaStatus({ ...open, verifiedAt: at(30_000) }, now)).toBe(
      "open",
    );
    expect(adminAreaStatus({ ...open, verifiedAt: at(120_000) }, now)).toBe(
      "needs-verification",
    );
    expect(
      adminAreaStatus({ ...open, verifiedAt: new Date(Number.NaN) }, now),
    ).toBe("needs-verification");
  });
});

describe("passkeyChangeRule", () => {
  const now = Date.parse("2026-12-21T12:00:00Z");
  const at = (offsetMs: number) => new Date(now + offsetMs);
  const none = { verifiedAt: null, enrolmentConfirmedAt: null };

  it("leaves accounts outside the admin table to the usual rule", () => {
    for (const hasPasskey of [true, false]) {
      expect(
        passkeyChangeRule({ inAdminTable: false, hasPasskey, ...none }, now),
      ).toBe("account");
    }
  });

  it("lets an admin with a passkey change passkeys only while unlocked", () => {
    const admin = { inAdminTable: true, hasPasskey: true };
    expect(passkeyChangeRule({ ...admin, ...none }, now)).toBe("refused");
    expect(
      passkeyChangeRule({ ...admin, ...none, verifiedAt: at(-60_000) }, now),
    ).toBe("unlocked");
    expect(
      passkeyChangeRule(
        { ...admin, ...none, verifiedAt: at(-ADMIN_VERIFICATION_WINDOW_MS) },
        now,
      ),
    ).toBe("refused");
    // The enrolment proof is for a first passkey only.
    expect(
      passkeyChangeRule(
        { ...admin, ...none, enrolmentConfirmedAt: at(-60_000) },
        now,
      ),
    ).toBe("refused");
  });

  it("lets an admin add a first passkey only after the enrolment proof", () => {
    const admin = { inAdminTable: true, hasPasskey: false };
    expect(passkeyChangeRule({ ...admin, ...none }, now)).toBe("refused");
    expect(
      passkeyChangeRule(
        { ...admin, ...none, enrolmentConfirmedAt: at(-60_000) },
        now,
      ),
    ).toBe("enrolling");
    expect(
      passkeyChangeRule(
        {
          ...admin,
          ...none,
          enrolmentConfirmedAt: at(-ADMIN_ENROLMENT_WINDOW_MS),
        },
        now,
      ),
    ).toBe("refused");
    expect(
      passkeyChangeRule(
        { ...admin, ...none, enrolmentConfirmedAt: at(120_000) },
        now,
      ),
    ).toBe("refused");
  });
});
