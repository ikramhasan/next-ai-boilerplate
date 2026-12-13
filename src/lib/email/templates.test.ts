import { describe, expect, it } from "vitest";
import {
  passwordChangedTemplate,
  resetPasswordTemplate,
  verifyEmailTemplate,
} from "@/lib/email/templates";

const hostile = '<img src=x onerror="alert(1)">';

describe("email templates", () => {
  it("escape user names in HTML and keep both parts", () => {
    for (const email of [
      verifyEmailTemplate({
        name: hostile,
        url: "https://app.test/v?t=1",
        expiresInMinutes: 60,
      }),
      resetPasswordTemplate({
        name: hostile,
        url: "https://app.test/r?t=1",
        expiresInMinutes: 30,
      }),
      passwordChangedTemplate({
        name: hostile,
        reason: "changed",
        when: "14 Dec 2026",
        recoverUrl: "https://app.test/forgot-password",
      }),
    ]) {
      expect(email.html).not.toContain("<img src=x");
      expect(email.html).toContain("&lt;img");
      expect(email.text.length).toBeGreaterThan(40);
      expect(email.subject).not.toContain("<");
    }
  });

  it("puts the link in both bodies", () => {
    const email = verifyEmailTemplate({
      name: "Ada",
      url: "https://app.test/api/auth/verify-email?token=abc&callbackURL=%2F",
      expiresInMinutes: 60,
    });
    expect(email.text).toContain(
      "https://app.test/api/auth/verify-email?token=abc",
    );
    expect(email.html).toContain("token=abc&amp;callbackURL");
  });
});
