import { describe, expect, it } from "vitest";
import { normalizeShareEmail, normalizeShareEmails } from "./emails";

describe("normalizeShareEmail", () => {
  it("trims and lower-cases, nothing more", () => {
    expect(normalizeShareEmail("  Ada.Lovelace+Work@Example.COM \n")).toBe(
      "ada.lovelace+work@example.com",
    );
  });
});

describe("normalizeShareEmails", () => {
  it("de-duplicates case-insensitively, keeping the first order", () => {
    expect(
      normalizeShareEmails(
        ["b@x.test", "A@x.test", " a@X.test ", "b@x.test", "c@x.test"],
        "owner@x.test",
      ),
    ).toEqual(["b@x.test", "a@x.test", "c@x.test"]);
  });

  it("leaves out the owner's own address in any case", () => {
    expect(
      normalizeShareEmails(["Owner@X.test", "friend@x.test"], " owner@x.TEST"),
    ).toEqual(["friend@x.test"]);
  });

  it("keeps +tag and dotted variants apart (different mailboxes)", () => {
    expect(
      normalizeShareEmails(
        ["ada@x.test", "ada+news@x.test", "a.da@x.test"],
        "owner@x.test",
      ),
    ).toEqual(["ada@x.test", "ada+news@x.test", "a.da@x.test"]);
  });

  it("drops blanks", () => {
    expect(normalizeShareEmails(["", "   "], "owner@x.test")).toEqual([]);
  });
});
