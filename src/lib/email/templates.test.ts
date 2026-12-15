import { describe, expect, it, vi } from "vitest";

vi.mock("server-only", () => ({}));

const {
  noteToSelfTemplate,
  passwordChangedTemplate,
  resetPasswordTemplate,
  verifyEmailTemplate,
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
