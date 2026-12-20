import { describe, expect, it } from "vitest";
import {
  announcementText,
  cleanAnnouncementText,
  isInternalLink,
  normalizeAnnouncementLink,
} from "./types";

describe("normalizeAnnouncementLink", () => {
  it("keeps https addresses and paths on this site", () => {
    expect(normalizeAnnouncementLink(" https://example.com/notes ")).toBe(
      "https://example.com/notes",
    );
    expect(normalizeAnnouncementLink("/settings")).toBe("/settings");
    expect(normalizeAnnouncementLink("/settings?tab=memory#top")).toBe(
      "/settings?tab=memory#top",
    );
  });

  it("refuses other schemes, other hosts in disguise and credentials", () => {
    for (const link of [
      "",
      "javascript:alert(1)",
      "JavaScript:alert(1)",
      "data:text/html,<script>alert(1)</script>",
      "http://example.com",
      "//evil.example",
      "/\\evil.example",
      "/a b",
      "example.com",
      "https://user:pass@example.com",
      "/\t/evil.example",
      "/a\nb",
      "/a\u0000b",
      "http://example.com/a b",
      "\thttp://example.com",
      `https://example.com/${"a".repeat(2000)}`,
      // Short enough as typed, too long once percent-encoded.
      `https://example.com/${"é".repeat(400)}`,
    ]) {
      expect(normalizeAnnouncementLink(link), link).toBeNull();
    }
  });

  it("stores an address as the browser reads it", () => {
    expect(normalizeAnnouncementLink("https://a\\@b.example")).toBe(
      "https://a/@b.example",
    );
  });

  it("keeps encoded backslashes and slashes inside the path", () => {
    expect(normalizeAnnouncementLink("/%5Cevil.example")).toBe(
      "/%5Cevil.example",
    );
    expect(normalizeAnnouncementLink("/%2F%2Fevil.example")).toBe(
      "/%2F%2Fevil.example",
    );
  });

  it("tells paths here from other sites", () => {
    expect(isInternalLink("/settings")).toBe(true);
    expect(isInternalLink("https://example.com")).toBe(false);
  });
});

describe("announcementText", () => {
  const messages = { en: "Maintenance tonight", bn: "আজ রাতে রক্ষণাবেক্ষণ" };

  it("picks the viewer's language", () => {
    expect(announcementText(messages, "bn")).toBe(messages.bn);
    expect(announcementText(messages, "en")).toBe(messages.en);
  });

  it("falls back to the default language", () => {
    expect(announcementText({ en: "Only English" }, "bn")).toBe("Only English");
    expect(announcementText({ en: "Only English", bn: "  " }, "bn")).toBe(
      "Only English",
    );
    expect(announcementText(messages, "fr")).toBe(messages.en);
  });
});

describe("cleanAnnouncementText", () => {
  it("makes one line", () => {
    expect(cleanAnnouncementText("  Down\n\ntonight\t at 22:00 ")).toBe(
      "Down tonight at 22:00",
    );
  });

  it("drops control characters and direction overrides", () => {
    expect(cleanAnnouncementText("a\u0007b\u202Ec\u2066d")).toBe("abcd");
  });

  it("keeps Bengali and emoji as typed", () => {
    expect(cleanAnnouncementText("আজ রাতে 🛠️")).toBe("আজ রাতে 🛠️");
  });
});
