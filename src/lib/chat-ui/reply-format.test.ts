import { describe, expect, it } from "vitest";
import { formatReplies, messageSegments, withoutQuotes } from "./reply-format";

describe("formatReplies", () => {
  it("quotes each passage above its reply, then the composer's text", () => {
    expect(
      formatReplies(
        [
          { quote: "An erased cell reads as a one.", text: "Why one?" },
          { quote: "First line\n\nSecond line", text: " Recoverable? " },
        ],
        "Keep it short.\n",
      ),
    ).toBe(
      "> An erased cell reads as a one.\n\nWhy one?\n\n" +
        "> First line\n>\n> Second line\n\nRecoverable?\n\nKeep it short.",
    );
  });

  it("is the text alone without replies, and the replies alone without text", () => {
    expect(formatReplies([], " hello ")).toBe("hello");
    expect(formatReplies([{ quote: "a", text: "b" }])).toBe("> a\n\nb");
  });
});

describe("messageSegments", () => {
  it("reads back what formatReplies wrote", () => {
    const replies = [
      { quote: "One\n\n  two\n> three", text: "First\n\nstill first" },
      { quote: "```\ncode\n```", text: "Second" },
    ];
    expect(messageSegments(formatReplies(replies, "Rest"))).toEqual([
      { kind: "quote", text: "One\n\n  two\n> three" },
      { kind: "text", text: "First\n\nstill first" },
      { kind: "quote", text: "```\ncode\n```" },
      { kind: "text", text: "Second\n\nRest" },
    ]);
  });

  it("keeps an ordinary message as it was typed", () => {
    const text = "- a\n  - b\n\n\n`x` **y** >_< >5\n1 > 0";
    expect(messageSegments(text)).toEqual([{ kind: "text", text }]);
    expect(messageSegments("  indented")).toEqual([
      { kind: "text", text: "  indented" },
    ]);
  });

  it("keeps later quotes apart from code in an earlier reply", () => {
    const second = { quote: "B", text: "two" };
    for (const text of ["```npm i``` fails, why?", "```js\nx\n```js\n```"]) {
      expect(
        messageSegments(formatReplies([{ quote: "A", text }, second])),
      ).toEqual([
        { kind: "quote", text: "A" },
        { kind: "text", text },
        { kind: "quote", text: "B" },
        { kind: "text", text: "two" },
      ]);
    }
    // One left open is closed.
    expect(formatReplies([{ quote: "A", text: "```\ncode" }, second])).toBe(
      "> A\n\n```\ncode\n```\n\n> B\n\ntwo",
    );
  });

  it("leaves lines inside a code fence alone", () => {
    const text = "```\n> npm test\n```";
    expect(messageSegments(text)).toEqual([{ kind: "text", text }]);
    expect(messageSegments(`${text}\n> quoted`)).toEqual([
      { kind: "text", text },
      { kind: "quote", text: "quoted" },
    ]);
  });
});

describe("withoutQuotes", () => {
  it("is what the user wrote, or the quote when there is nothing else", () => {
    expect(withoutQuotes("> a\n\nWhy?\n\n> b\n\nHow?")).toBe("Why?\n\nHow?");
    expect(withoutQuotes("> only this")).toBe("only this");
  });
});
