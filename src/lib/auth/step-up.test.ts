import { APIError } from "better-auth/api";
import { beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("server-only", () => ({}));

const api = {
  verifyPassword: vi.fn(),
  verifyTOTP: vi.fn(),
  verifyBackupCode: vi.fn(),
};
vi.mock("@/lib/auth/auth", () => ({ getAuth: () => ({ api }) }));
// The real one loads the database client; only the class matters here.
vi.mock("@/lib/auth/action", () => ({
  ActionError: class ActionError extends Error {
    constructor(
      readonly status: number,
      readonly key: string,
    ) {
      super(key);
    }
  },
}));

const { provePassword, proveSecondFactor, refusedAs } = await import(
  "@/lib/auth/step-up"
);
const { ActionError } = await import("@/lib/auth/action");

const headers = new Headers({ cookie: "session=abc" });
const refused = () => APIError.from("BAD_REQUEST", { code: "X", message: "x" });

async function keyOf(promise: Promise<unknown>): Promise<string | null> {
  try {
    await promise;
    return null;
  } catch (error) {
    expect(error).toBeInstanceOf(ActionError);
    return (error as InstanceType<typeof ActionError>).key;
  }
}

beforeEach(() => {
  for (const fn of Object.values(api)) {
    fn.mockReset();
    fn.mockResolvedValue({});
  }
});

describe("provePassword", () => {
  it("asks for a password before calling anything", async () => {
    expect(await keyOf(provePassword(undefined, headers))).toBe(
      "settings.errors.enterPassword",
    );
    expect(await keyOf(provePassword("", headers))).toBe(
      "settings.errors.enterPassword",
    );
    expect(api.verifyPassword).not.toHaveBeenCalled();
  });

  it("checks it with the session's headers", async () => {
    expect(await keyOf(provePassword("hunter22", headers))).toBeNull();
    expect(api.verifyPassword).toHaveBeenCalledWith({
      body: { password: "hunter22" },
      headers,
    });
  });

  it("words Better Auth's refusal", async () => {
    api.verifyPassword.mockRejectedValue(refused());
    expect(await keyOf(provePassword("wrong", headers))).toBe(
      "settings.errors.wrongPassword",
    );
  });
});

describe("proveSecondFactor", () => {
  it("asks nothing when two-factor is off", async () => {
    expect(
      await keyOf(proveSecondFactor({ twoFactorEnabled: false }, "", headers)),
    ).toBeNull();
    expect(api.verifyTOTP).not.toHaveBeenCalled();
    expect(api.verifyBackupCode).not.toHaveBeenCalled();
  });

  it("asks for a code when it is on", async () => {
    for (const input of [undefined, "", "   "]) {
      expect(
        await keyOf(
          proveSecondFactor({ twoFactorEnabled: true }, input, headers),
        ),
      ).toBe("settings.errors.enterTwoFactor");
    }
  });

  it("checks six digits as an authenticator code, spaces removed", async () => {
    await proveSecondFactor({ twoFactorEnabled: true }, "123 456", headers);
    expect(api.verifyTOTP).toHaveBeenCalledWith({
      body: { code: "123456" },
      headers,
    });
    expect(api.verifyBackupCode).not.toHaveBeenCalled();
  });

  it("checks anything else as a backup code, without a new session", async () => {
    await proveSecondFactor({ twoFactorEnabled: true }, "abcde-12345", headers);
    expect(api.verifyBackupCode).toHaveBeenCalledWith({
      body: { code: "abcde-12345", disableSession: true },
      headers,
    });
    expect(api.verifyTOTP).not.toHaveBeenCalled();
  });

  it("words a refused code", async () => {
    api.verifyTOTP.mockRejectedValue(refused());
    expect(
      await keyOf(
        proveSecondFactor({ twoFactorEnabled: true }, "000000", headers),
      ),
    ).toBe("settings.errors.wrongTwoFactor");
  });
});

describe("refusedAs", () => {
  it("rethrows anything that is not a Better Auth refusal", async () => {
    const failure = new Error("database down");
    await expect(
      refusedAs("settings.errors.wrongPassword", () => Promise.reject(failure)),
    ).rejects.toBe(failure);
  });
});
