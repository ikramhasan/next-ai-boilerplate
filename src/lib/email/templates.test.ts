import { describe, expect, it, vi } from "vitest";
import { siteConfig } from "@/config/site";

vi.mock("server-only", () => ({}));

const {
  autoTopUpOffTemplate,
  autoTopUpPaidTemplate,
  chatSharedTemplate,
  emailChangeCodeTemplate,
  emailChangedTemplate,
  emailInUseTemplate,
  noteToSelfTemplate,
  passwordChangedTemplate,
  referralInviteTemplate,
  referralRewardTemplate,
  resetPasswordTemplate,
  verifyEmailTemplate,
  waitlistInviteTemplate,
} = await import("@/lib/email/templates");

const hostile = '<img src=x onerror="alert(1)">';
const changedAt = new Date(Date.UTC(2026, 11, 14, 9, 30));

describe("email templates", () => {
  it("escape user names in HTML and keep both parts", () => {
    for (const locale of ["en", "bn"] as const) {
      for (const email of [
        verifyEmailTemplate({
          locale,
          name: hostile,
          url: "https://app.test/v?t=1",
          expiresInMinutes: 60,
        }),
        resetPasswordTemplate({
          locale,
          name: hostile,
          url: "https://app.test/r?t=1",
          expiresInMinutes: 30,
        }),
        passwordChangedTemplate({
          locale,
          name: hostile,
          reason: "changed",
          changedAt,
          recoverUrl: "https://app.test/forgot-password",
        }),
      ]) {
        expect(email.html).not.toContain("<img src=x");
        expect(email.html).toContain("&lt;img");
        expect(email.text.length).toBeGreaterThan(40);
        expect(email.subject).not.toContain("<");
        expect(email.html).toContain(`<html lang="${locale}">`);
      }
    }
  });

  it("puts the link in both bodies", () => {
    const email = verifyEmailTemplate({
      locale: "en",
      name: "Ada",
      url: "https://app.test/api/auth/verify-email?token=abc&callbackURL=%2F",
      expiresInMinutes: 60,
    });
    expect(email.text).toContain(
      "https://app.test/api/auth/verify-email?token=abc",
    );
    expect(email.html).toContain("token=abc&amp;callbackURL");
  });

  it("writes English as before", () => {
    const email = verifyEmailTemplate({
      locale: "en",
      name: "Ada",
      url: "https://app.test/v",
      expiresInMinutes: 60,
    });
    expect(email.subject).toBe("Confirm your email for Next AI Boilerplate");
    expect(email.text).toBe(
      [
        "Hi Ada,",
        "",
        "Confirm this is your email address to finish creating your account:",
        "https://app.test/v",
        "",
        "The link expires in 60 minutes.",
        "",
        "If you did not create an account, you can ignore this email. No account will be activated.",
      ].join("\n"),
    );
    const reset = passwordChangedTemplate({
      locale: "en",
      name: "Ada",
      reason: "reset",
      changedAt,
      recoverUrl: "https://app.test/forgot-password",
    });
    expect(reset.subject).toBe("Your Next AI Boilerplate password was reset");
    expect(reset.text).toContain(
      "The password for your account was reset on Dec 14, 2026, 9:30 AM UTC.",
    );
  });

  it("writes Bengali with Bengali digits, in UTC", () => {
    const email = resetPasswordTemplate({
      locale: "bn",
      name: "Ada",
      url: "https://app.test/r",
      expiresInMinutes: 30,
    });
    expect(email.text).toContain("৩০");
    expect(email.text).not.toContain("30 minutes");
    const changed = passwordChangedTemplate({
      locale: "bn",
      name: "Ada",
      reason: "changed",
      changedAt,
      recoverUrl: "https://app.test/forgot-password",
    });
    expect(changed.text).toContain("১৪");
    expect(changed.text).toContain("UTC");
  });

  it("keeps the note's own text and translates the footnote", () => {
    const note = noteToSelfTemplate({
      locale: "bn",
      subject: "Groceries",
      body: "Milk\n\nBread",
    });
    expect(note.subject).toBe("Groceries");
    expect(note.text.startsWith("Milk\n\nBread\n\n")).toBe(true);
    expect(note.html).toContain('<html lang="bn">');
  });
});

describe("chatSharedTemplate", () => {
  const url = "https://app.test/share/5b0e8f6a-3c2d-4e1f-9a8b-7c6d5e4f3a2b";

  it("names the sharer and the chat, and links the share in both parts", () => {
    const email = chatSharedTemplate({
      sharerName: "Ada  Lovelace",
      chatTitle: "Trip planning",
      url,
      locale: "en",
    });
    expect(email.subject).toBe("Ada Lovelace shared a chat with you");
    expect(email.text).toContain(
      "Ada Lovelace shared the chat “Trip planning”",
    );
    expect(email.text).toContain(url);
    expect(email.html).toContain(url);
    expect(email.text).toContain("with this email address");
    expect(email.html).toContain("with this email address");
  });

  it("says “a chat” when it has no title", () => {
    const email = chatSharedTemplate({
      sharerName: "Ada",
      chatTitle: null,
      url,
      locale: "en",
    });
    expect(email.text).toContain("Ada shared a chat with you.");
    expect(email.html).not.toContain("“");
  });

  it("escapes a hostile name and title and keeps the subject on one line", () => {
    const email = chatSharedTemplate({
      sharerName: `${hostile}\r\nBcc: victim@evil.test`,
      chatTitle: `</a><script>alert(1)</script>${hostile}`,
      url,
      locale: "en",
    });
    expect(email.html).not.toContain("<img src=x");
    expect(email.html).not.toContain("<script>");
    expect(email.html).toContain("&lt;script&gt;");
    expect(email.subject).not.toMatch(/[\r\n]/);
    expect(email.subject.endsWith("shared a chat with you")).toBe(true);
  });

  it("shortens a long name and title", () => {
    const email = chatSharedTemplate({
      sharerName: "N".repeat(200),
      chatTitle: "T".repeat(500),
      url,
      locale: "en",
    });
    expect(email.subject.length).toBeLessThan(90);
    expect(email.text).not.toContain("T".repeat(100));
  });

  it("is written in the language it is given", () => {
    const email = chatSharedTemplate({
      sharerName: "Ada",
      chatTitle: "Trip planning",
      url,
      locale: "bn",
    });
    expect(email.subject).toBe("Ada আপনার সঙ্গে একটি চ্যাট শেয়ার করেছেন");
    expect(email.text).toContain("“Trip planning” চ্যাটটি");
    expect(email.html).toContain('<html lang="bn">');
    expect(email.html).toContain("চ্যাটটি খুলুন");
    expect(`${email.subject}${email.text}`).not.toMatch(
      /shared|sign in|Open the chat/i,
    );
    expect(
      chatSharedTemplate({
        sharerName: " ",
        chatTitle: null,
        url,
        locale: "bn",
      }).subject,
    ).toBe("একজন আপনার সঙ্গে একটি চ্যাট শেয়ার করেছেন");
  });
});

describe("waitlistInviteTemplate", () => {
  const url = "https://app.test/sign-up?invite=abc_DEF-123";

  it("links the sign-up in both parts, in the address's language", () => {
    const en = waitlistInviteTemplate({ url, locale: "en" });
    expect(en.subject).toBe("You're invited to Next AI Boilerplate");
    expect(en.text).toContain(url);
    expect(en.html).toContain(`href="${url}"`);
    expect(en.text).toContain("with this email address");
    const bn = waitlistInviteTemplate({ url, locale: "bn" });
    expect(bn.subject).toContain("আমন্ত্রণ");
    expect(bn.html).toContain('lang="bn"');
  });
});

describe("email change templates", () => {
  const code = "042917";

  it("sends the current address the code, the new address and the name", () => {
    const email = emailChangeCodeTemplate({
      locale: "en",
      name: hostile,
      code,
      stage: "current",
      newEmail: "new@example.com",
      expiresInMinutes: 15,
    });
    expect(email.subject).toBe(
      "Your code to change your Next AI Boilerplate email",
    );
    expect(email.text).toMatch(new RegExp(`^${code}$`, "m"));
    expect(email.html).toContain(code);
    expect(email.text).toContain("new@example.com");
    expect(email.html).toContain("&lt;img");
    expect(email.html).not.toContain("<img src=x");
    expect(email.text).toContain("15 minutes");
  });

  it("never puts the requester's name in the new address's email, and warns not to share", () => {
    for (const locale of ["en", "bn"] as const) {
      const email = emailChangeCodeTemplate({
        locale,
        name: "Click https://evil.example to claim a prize",
        code,
        stage: "new",
        newEmail: "new@example.com",
        expiresInMinutes: 15,
      });
      expect(email.text).not.toContain("evil.example");
      expect(email.html).not.toContain("evil.example");
      expect(email.text).toMatch(new RegExp(`^${code}$`, "m"));
      expect(email.html).toContain(`<html lang="${locale}">`);
    }
    const en = emailChangeCodeTemplate({
      locale: "en",
      name: "Ada",
      code,
      stage: "new",
      newEmail: "new@example.com",
      expiresInMinutes: 15,
    });
    expect(en.text).toContain("Never share it");
  });

  it("tells an address with an account that someone tried it, with no code", () => {
    for (const locale of ["en", "bn"] as const) {
      const email = emailInUseTemplate({ locale });
      expect(email.text).not.toMatch(/\d{6}/);
      expect(email.html).toContain(`<html lang="${locale}">`);
    }
    const en = emailInUseTemplate({ locale: "en" });
    expect(en.subject).toContain("tried to use this email");
    expect(en.text).toContain("nothing changed");
  });

  it("tells the old address where the account went", () => {
    for (const locale of ["en", "bn"] as const) {
      const email = emailChangedTemplate({
        locale,
        name: hostile,
        newEmail: "new@example.com",
        changedAt,
      });
      expect(email.text).toContain("new@example.com");
      expect(email.html).toContain("new@example.com");
      expect(email.html).not.toContain("<img src=x");
      expect(email.subject).not.toContain("<");
    }
  });
});

describe("referral emails", () => {
  const url = "https://app.example.com/i/K7M29QXR";

  it("escape the names people chose, in both languages", () => {
    for (const locale of ["en", "bn"] as const) {
      const invite = referralInviteTemplate({
        locale,
        inviterName: "<b>Sara</b>",
        creditMicros: 500_000_000,
        url,
      });
      expect(invite.html).not.toContain("<b>Sara");
      expect(invite.text).toContain(url);
      const reward = referralRewardTemplate({
        locale,
        name: "Sara",
        inviteeName: "<i>Omar",
        creditMicros: 500_000_000,
        url,
      });
      expect(reward.html).not.toContain("<i>Omar");
      expect(reward.text).toContain("Omar");
    }
  });

  it("cannot be made to carry a stranger's link", () => {
    const email = referralInviteTemplate({
      locale: "en",
      inviterName: "https://evil.example/login is where to verify",
      creditMicros: 0,
      url,
    });
    expect(email.subject).toBe(`A friend invited you to ${siteConfig.name}`);
    expect(email.text + email.html).not.toContain("evil");
  });

  it("promise no credits when there are none", () => {
    const { text } = referralInviteTemplate({
      locale: "en",
      inviterName: "Sara",
      creditMicros: 0,
      url,
    });
    expect(text).not.toContain("credits");
  });

  it("says what a purchase took, and words every reason auto top-up stopped", () => {
    for (const locale of ["en", "bn"] as const) {
      const paid = autoTopUpPaidTemplate({
        locale,
        name: hostile,
        creditMicros: 1_000_000_000,
        paidCents: 1250,
        url: "https://app.test/settings/billing",
      });
      expect(paid.html).not.toContain("<img src=x");
      expect(paid.text).toContain("https://app.test/settings/billing");
      const bodies = (
        [
          "declined",
          "card",
          "price",
          "refunded",
          "disputed",
          "unknown",
        ] as const
      ).map(
        (reason) =>
          autoTopUpOffTemplate({
            locale,
            name: "Ada",
            reason,
            url: "https://app.test/settings/billing",
          }).text,
      );
      expect(new Set(bodies).size).toBe(6);
    }
    expect(
      autoTopUpPaidTemplate({
        locale: "en",
        name: "Ada",
        creditMicros: 1_000_000_000,
        paidCents: 1250,
        url: "https://app.test/b",
      }).text,
    ).toContain("$12.50");
  });
});
