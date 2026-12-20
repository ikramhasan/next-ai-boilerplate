import { describe, expect, it } from "vitest";
import { normalizeWaitlistEmail, waitlistEmailSchema } from "./email";

describe("waitlist addresses", () => {
  it("are stored trimmed and lower-cased, nothing else", () => {
    expect(normalizeWaitlistEmail("  Ada.Lovelace+AI@Example.COM ")).toBe(
      "ada.lovelace+ai@example.com",
    );
  });

  it("accept a typed address in its stored form", () => {
    expect(waitlistEmailSchema.parse(" Grace@Navy.Example ")).toBe(
      "grace@navy.example",
    );
  });

  it("refuse what is not an address, or too long for one", () => {
    for (const value of ["", "grace", "@navy.example", 42, null]) {
      expect(waitlistEmailSchema.safeParse(value).success).toBe(false);
    }
    const long = `${"a".repeat(64)}@${"b".repeat(186)}.com`;
    expect(long.length).toBe(255);
    expect(waitlistEmailSchema.safeParse(long).success).toBe(false);
  });
});
