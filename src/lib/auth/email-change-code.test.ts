import { describe, expect, it, vi } from "vitest";

vi.mock("server-only", () => ({}));

import {
  type CodeBinding,
  codeMatches,
  generateCode,
  hashCode,
  normalizeCode,
} from "./email-change-code";

const SECRET = "s".repeat(32);
const BINDING: CodeBinding = {
  userId: "0190b7a0-0000-7000-8000-000000000001",
  sessionId: "0190b7a0-0000-7000-8000-000000000002",
  stage: "current",
  currentEmail: "ada@example.com",
  newEmail: "ada@new.example",
};

describe("email change codes", () => {
  it("are six digits, leading zeros kept", () => {
    for (let index = 0; index < 200; index++) {
      expect(generateCode()).toMatch(/^\d{6}$/);
    }
  });

  it("match only the code they were made from", () => {
    const stored = hashCode(SECRET, BINDING, "042137");
    expect(stored).not.toContain("042137");
    expect(codeMatches(SECRET, stored, BINDING, "042137")).toBe(true);
    expect(codeMatches(SECRET, stored, BINDING, "042138")).toBe(false);
    expect(codeMatches(`${SECRET}x`, stored, BINDING, "042137")).toBe(false);
  });

  it("are bound to the user, session, stage and both addresses", () => {
    const stored = hashCode(SECRET, BINDING, "042137");
    const changes: Partial<CodeBinding>[] = [
      { userId: "0190b7a0-0000-7000-8000-000000000009" },
      { sessionId: "0190b7a0-0000-7000-8000-000000000009" },
      { stage: "new" },
      { currentEmail: "eve@example.com" },
      { newEmail: "eve@example.com" },
    ];
    for (const change of changes) {
      expect(
        codeMatches(SECRET, stored, { ...BINDING, ...change }, "042137"),
      ).toBe(false);
    }
  });

  it("are salted: the same code twice stores differently", () => {
    const first = hashCode(SECRET, BINDING, "042137");
    const second = hashCode(SECRET, BINDING, "042137");
    expect(first).not.toBe(second);
    expect(codeMatches(SECRET, second, BINDING, "042137")).toBe(true);
  });

  it("never match when no code was sent or the stored value is malformed", () => {
    expect(codeMatches(SECRET, null, BINDING, "042137")).toBe(false);
    expect(codeMatches(SECRET, "", BINDING, "042137")).toBe(false);
    expect(codeMatches(SECRET, "nosalt", BINDING, "042137")).toBe(false);
    expect(codeMatches(SECRET, "salt.short", BINDING, "042137")).toBe(false);
  });

  it("are typed with spaces or a dash, and nothing else", () => {
    expect(normalizeCode("042137")).toBe("042137");
    expect(normalizeCode(" 042 137 ")).toBe("042137");
    expect(normalizeCode("042-137")).toBe("042137");
    expect(normalizeCode("42137")).toBeNull();
    expect(normalizeCode("0421370")).toBeNull();
    expect(normalizeCode("04213a")).toBeNull();
    expect(normalizeCode("０４２１３７")).toBeNull();
  });
});
