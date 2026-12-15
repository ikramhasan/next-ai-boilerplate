import { createTranslator } from "next-intl";
import { describe, expect, it } from "vitest";
import type { Locale } from "@/i18n/config";
import { MESSAGES } from "@/i18n/messages";
import {
  addEmailChips,
  checkInvite,
  commitTyped,
  type InviteMessage,
  isValidShareEmail,
  sendableEmails,
  splitEmails,
} from "./share-dialog-emails";
import { emailListMessage } from "./share-dialog-format";

/** A message of the address field in words, as the dialog shows it. */
function words(message: InviteMessage | null, locale: Locale = "en") {
  if (!message) {
    return null;
  }
  const t = createTranslator({
    locale,
    messages: MESSAGES[locale],
    namespace: "sharing.invite.checks",
  });
  return t(message.key, message.values);
}

function list(emails: string[], locale: Locale = "en") {
  const t = createTranslator({
    locale,
    messages: MESSAGES[locale],
    namespace: "sharing.outcomes",
  });
  const { key, values } = emailListMessage(emails);
  return t(key, values);
}

function error(check: ReturnType<typeof checkInvite>, locale: Locale = "en") {
  return check.ok ? null : words(check.error, locale);
}

const none = new Set<string>();

describe("splitEmails", () => {
  it("splits on commas, semicolons, spaces and newlines", () => {
    expect(
      splitEmails("a@x.com, b@x.com;c@x.com\nd@x.com\te@x.com  f@x.com,,"),
    ).toEqual([
      "a@x.com",
      "b@x.com",
      "c@x.com",
      "d@x.com",
      "e@x.com",
      "f@x.com",
    ]);
  });

  it("takes the address from a mail client's name <address> form", () => {
    expect(
      splitEmails(
        'Ada Lovelace <ada@example.com>, "Turing, Alan" <alan@example.com>; bob@example.com',
      ),
    ).toEqual(["ada@example.com", "alan@example.com", "bob@example.com"]);
  });

  it("drops a mailto: prefix and empty parts", () => {
    expect(splitEmails("mailto:ada@example.com ,  ; ")).toEqual([
      "ada@example.com",
    ]);
  });
});

describe("isValidShareEmail", () => {
  it("accepts what the server accepts", () => {
    expect(isValidShareEmail("ada.lovelace+notes@example.co.uk")).toBe(true);
    expect(isValidShareEmail("ada@example")).toBe(false);
    expect(isValidShareEmail("ada@@example.com")).toBe(false);
    expect(isValidShareEmail("not an email")).toBe(false);
  });

  it("refuses an address over 254 characters", () => {
    const local = "a".repeat(64);
    const domain = `${"b".repeat(60)}.${"c".repeat(60)}.${"d".repeat(60)}.com`;
    const ok = `${local}@${domain}`;
    expect(ok.length).toBeLessThanOrEqual(254);
    expect(isValidShareEmail(ok)).toBe(true);
    expect(isValidShareEmail(`${local}@e${domain}`.padEnd(255, "x"))).toBe(
      false,
    );
  });
});

describe("addEmailChips", () => {
  it("normalises, de-duplicates case-insensitively and marks invalid ones", () => {
    const chips = addEmailChips(
      [],
      "Ada@Example.com, ada@example.com ADA@EXAMPLE.COM, nope, bob@example.com",
      none,
    );
    expect(chips).toEqual([
      { email: "ada@example.com", status: "valid" },
      { email: "nope", status: "invalid" },
      { email: "bob@example.com", status: "valid" },
    ]);
  });

  it("keeps existing chips and adds nothing twice", () => {
    const first = addEmailChips([], "ada@example.com", none);
    expect(
      addEmailChips(first, "ADA@example.com, eve@example.com", none),
    ).toEqual([
      { email: "ada@example.com", status: "valid" },
      { email: "eve@example.com", status: "valid" },
    ]);
  });

  it("does not add addresses that already have access", () => {
    const chips = addEmailChips(
      [],
      "ada@example.com Bob@example.com",
      new Set(["bob@example.com"]),
    );
    expect(chips).toEqual([{ email: "ada@example.com", status: "valid" }]);
    expect(sendableEmails(chips)).toEqual(["ada@example.com"]);
  });
});

describe("commitTyped", () => {
  it("commits what is before the last separator", () => {
    expect(commitTyped("bob@example.com, ada@exa")).toEqual({
      done: "bob@example.com",
      rest: "ada@exa",
    });
    expect(commitTyped("bob@example.com ")).toEqual({
      done: "bob@example.com",
      rest: "",
    });
    expect(commitTyped("ada@exa")).toEqual({ done: "", rest: "ada@exa" });
  });
});

describe("formatting", () => {
  it("formats lists of addresses", () => {
    expect(list(["a@x.com"])).toBe("a@x.com");
    expect(list(["a@x.com", "b@x.com"])).toBe("a@x.com and b@x.com");
    expect(list(["a@x.com", "b@x.com", "c@x.com"])).toBe(
      "a@x.com, b@x.com and 1 other",
    );
    expect(list(["a@x.com", "b@x.com", "c@x.com", "d@x.com"])).toBe(
      "a@x.com, b@x.com and 2 others",
    );
    expect(list(["a@x.com", "b@x.com", "c@x.com", "d@x.com"], "bn")).toBe(
      "a@x.com, b@x.com এবং আরও ২ জন",
    );
  });
});

describe("checkInvite", () => {
  const limits = { perRequest: 2, maxRecipients: 3 };
  const chips = (statuses: ("valid" | "invalid")[]) =>
    statuses.map((status, index) => ({ email: `p${index}@x.com`, status }));

  it("refuses invalid addresses and the limits, in one short line", () => {
    expect(error(checkInvite(chips(["valid", "invalid"]), 0, limits))).toBe(
      "Fix or remove the highlighted address.",
    );
    expect(error(checkInvite(chips(["invalid", "invalid"]), 0, limits))).toBe(
      "Fix or remove the highlighted addresses.",
    );
    expect(
      error(checkInvite(chips(["valid", "valid", "valid"]), 0, limits)),
    ).toBe("You can invite up to 2 people at a time.");
    expect(error(checkInvite(chips(["valid", "valid"]), 2, limits))).toBe(
      "A chat can be shared with up to 3 people.",
    );
    expect(error(checkInvite(chips(["valid", "valid"]), 2, limits), "bn")).toBe(
      "একটি চ্যাট সর্বোচ্চ ৩ জনের সঙ্গে শেয়ার করা যায়।",
    );
  });

  it("says nothing when there is nothing to send", () => {
    expect(checkInvite([], 0, limits)).toEqual({ ok: false, error: null });
  });

  it("sends the valid addresses", () => {
    expect(checkInvite(chips(["valid", "valid"]), 1, limits)).toEqual({
      ok: true,
      emails: ["p0@x.com", "p1@x.com"],
    });
  });
});
