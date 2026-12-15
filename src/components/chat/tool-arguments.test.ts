import { createTranslator } from "next-intl";
import { describe, expect, it } from "vitest";
import { MESSAGES } from "@/i18n/messages";
import {
  humanizeKey,
  isSecretKey,
  MASK,
  summarizeArguments,
  truncate,
} from "./tool-arguments";
import type { ToolWords } from "./tool-presentation";

const words: ToolWords = {
  t: createTranslator({
    locale: "en",
    messages: MESSAGES.en,
    namespace: "chat.tools",
  }),
  locale: "en",
};

describe("tool arguments in words", () => {
  it("humanises keys", () => {
    expect(humanizeKey("markdown_text")).toBe("Markdown text");
    expect(humanizeKey("documentId")).toBe("Document ID");
    expect(humanizeKey("page-url")).toBe("Page URL");
    expect(humanizeKey("cc")).toBe("CC");
    // An empty key is worded by the summary ("Value").
    expect(humanizeKey("")).toBe("");
    expect(summarizeArguments({ "": 1 }, words).lines[0]?.label).toBe("Value");
  });

  it("masks values under secret-looking keys only", () => {
    for (const key of [
      "password",
      "api_key",
      "apiKey",
      "APIKEY",
      "access_token",
      "refreshToken",
      "client_secret",
      "privateKey",
      "Authorization",
      "session_id",
    ]) {
      expect(isSecretKey(key), key).toBe(true);
    }
    for (const key of [
      "author",
      "footprint",
      "mapping",
      "tokens_used_note",
      "subject",
      "spin_count",
    ]) {
      // "tokens" is not "token": counts of tokens are not secrets.
      expect(isSecretKey(key), key).toBe(false);
    }
    const { lines } = summarizeArguments(
      { password: "hunter2", token: "" },
      words,
    );
    expect(lines).toEqual([
      { key: "password", label: "Password", value: MASK, masked: true },
      // Nothing to hide in an empty value.
      { key: "token", label: "Token", value: "Empty" },
    ]);
  });

  it("cuts long values by what the eye counts, never inside an emoji", () => {
    expect(truncate("short", 10)).toBe("short");
    const family = "👨‍👩‍👧‍👦";
    expect(truncate(family.repeat(5), 3)).toBe(`${family.repeat(2)}…`);
    expect(truncate("日本語のテキストです", 5)).toBe("日本語の…");
  });

  it("summarises nested values instead of expanding them", () => {
    const { lines, more } = summarizeArguments(
      {
        title: "  Meeting\n\nnotes  ",
        labels: ["a", "b", 3, true],
        recipients: [{ email: "a@example.com" }, { email: "b@example.com" }],
        options: { draft: true, private: false },
        empty_list: [],
        empty_object: {},
        nothing: null,
        count: 12345,
        skipped: undefined,
      },
      words,
    );
    expect(lines.map((line) => [line.label, line.value])).toEqual([
      ["Title", "Meeting notes"],
      ["Labels", "a, b, 3, Yes"],
      ["Recipients", "2 items"],
      ["Options", "2 fields"],
      ["Empty list", "None"],
      ["Empty object", "None"],
    ]);
    expect(more).toBe(2);
  });

  it("shows at most the asked number of lines, and how many more there are", () => {
    const args = Object.fromEntries(
      Array.from({ length: 20 }, (_, index) => [`field_${index}`, index]),
    );
    const { lines, more } = summarizeArguments(args, words, { maxLines: 5 });
    expect(lines).toHaveLength(5);
    expect(more).toBe(15);
  });

  it("returns nothing for arguments that are not an object", () => {
    expect(summarizeArguments(null, words)).toEqual({ lines: [], more: 0 });
    expect(summarizeArguments("text", words)).toEqual({ lines: [], more: 0 });
    expect(summarizeArguments([1, 2], words)).toEqual({ lines: [], more: 0 });
  });
});
