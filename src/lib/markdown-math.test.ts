import { describe, expect, it } from "vitest";
import { normalizeMathBlocks, normalizeMathDelimiters } from "./markdown-math";

describe("normalizeMathDelimiters", () => {
  it("leaves text without math untouched", () => {
    const text = "Plain text with $5 and $10, and [a link](https://x.y).";
    expect(normalizeMathDelimiters(text)).toBe(text);
  });

  it("turns \\(…\\) into inline math", () => {
    expect(normalizeMathDelimiters("Area is \\(\\pi r^2\\) here.")).toBe(
      "Area is $$\\pi r^2$$ here.",
    );
  });

  it("turns \\[…\\] inside a line into inline math", () => {
    expect(normalizeMathDelimiters("so \\[x+1\\] holds")).toBe(
      "so $$x+1$$ holds",
    );
  });

  it("turns a one-line \\[…\\] into a display block", () => {
    expect(normalizeMathDelimiters("\\[ E = mc^2 \\]")).toBe(
      "$$\nE = mc^2\n$$",
    );
  });

  it("turns a multi-line \\[ … \\] into a display block", () => {
    const input = ["Before", "\\[", "a^2 + b^2", "= c^2", "\\]", "After"].join(
      "\n",
    );
    expect(normalizeMathDelimiters(input)).toBe(
      ["Before", "$$", "a^2 + b^2", "= c^2", "$$", "After"].join("\n"),
    );
  });

  it("keeps the content on the \\[ and \\] lines", () => {
    expect(normalizeMathDelimiters("\\[ a = b\n+ c \\]")).toBe(
      "$$\na = b\n+ c\n$$",
    );
  });

  it("turns a lone $$…$$ line into a display block", () => {
    expect(normalizeMathDelimiters("Then:\n\n$$\\int_0^1 x\\,dx$$\n")).toBe(
      "Then:\n\n$$\n\\int_0^1 x\\,dx\n$$\n",
    );
  });

  it("keeps the indentation of a block inside a list", () => {
    expect(normalizeMathDelimiters("- item\n  \\[x\\]")).toBe(
      "- item\n  $$\n  x\n  $$",
    );
  });

  it("leaves $$ blocks that are already blocks alone", () => {
    const text = "$$\nx = 1\n$$";
    expect(normalizeMathDelimiters(text)).toBe(text);
  });

  it("leaves inline $$…$$ inside a sentence alone", () => {
    const text = "Then $$x$$ is inline.";
    expect(normalizeMathDelimiters(text)).toBe(text);
  });

  it("never touches fenced code", () => {
    const text = "```latex\n\\[ x \\]\n\\(y\\)\n$$z$$\n```\n\\(w\\)";
    expect(normalizeMathDelimiters(text)).toBe(
      "```latex\n\\[ x \\]\n\\(y\\)\n$$z$$\n```\n$$w$$",
    );
  });

  it("never touches tilde fences or longer fences", () => {
    const text = "~~~~\n\\(a\\)\n~~~\n\\(b\\)\n~~~~";
    expect(normalizeMathDelimiters(text)).toBe(text);
  });

  it("never touches inline code", () => {
    expect(normalizeMathDelimiters("Write `\\(x\\)` to get \\(x\\).")).toBe(
      "Write `\\(x\\)` to get $$x$$.",
    );
  });

  it("handles double-backtick code spans", () => {
    expect(normalizeMathDelimiters("``a ` \\(b\\)`` and \\(c\\)")).toBe(
      "``a ` \\(b\\)`` and $$c$$",
    );
  });

  it("leaves an escaped backslash alone", () => {
    const text = "A path: C:\\\\(dir\\\\) stays.";
    expect(normalizeMathDelimiters(text)).toBe(text);
  });

  it("leaves an empty \\(\\) alone", () => {
    const text = "Empty \\( \\) parens.";
    expect(normalizeMathDelimiters(text)).toBe(text);
  });

  it("leaves an unclosed \\[ as text (still streaming)", () => {
    const text = "\\[\nx + 1";
    expect(normalizeMathDelimiters(text)).toBe(text);
  });

  it("does not join a \\[ across a blank line", () => {
    const text = "\\[\nx\n\ny \\]";
    expect(normalizeMathDelimiters(text)).toBe("\\[\nx\n\ny \\]");
  });

  it("reads two \\[…\\] on one line as two inline expressions", () => {
    expect(normalizeMathDelimiters("\\[a\\] and \\[b\\]")).toBe(
      "$$a$$ and $$b$$",
    );
  });

  it("handles several inline expressions on a line", () => {
    expect(normalizeMathDelimiters("\\(a\\), \\(b\\) and \\(c\\)")).toBe(
      "$$a$$, $$b$$ and $$c$$",
    );
  });

  describe("leaves code alone wherever it is", () => {
    it.each([
      [
        "a fence in a list",
        "1. Step\n\n    ```bash\n    find . \\( -o \\)\n    ```",
      ],
      ["a fence in a block quote", "> ```tex\n> \\(x\\)\n> $$y$$\n> ```"],
      ["an indented code block", "Text\n\n    $$z$$\n    \\[w\\]"],
      ["a code span across lines", "A `code span\n\\(x\\) continues` here"],
    ])("%s", (_, text) => {
      expect(normalizeMathDelimiters(text)).toBe(text);
    });
  });

  it("leaves a link's destination alone and reads its text", () => {
    const text =
      "[Mercury](https://en.wikipedia.org/wiki/Mercury_\\(planet\\)) and \\(x\\)";
    expect(normalizeMathDelimiters(text)).toBe(
      "[Mercury](https://en.wikipedia.org/wiki/Mercury_\\(planet\\)) and $$x$$",
    );
    expect(
      normalizeMathDelimiters("[see \\(x^2\\)](https://x.y/\\(a\\))"),
    ).toBe("[see $$x^2$$](https://x.y/\\(a\\))");
  });

  it("leaves autolinks and images alone", () => {
    const text = "<https://x.y/\\(a+b\\)> ![\\(a+b\\)](i.png)";
    expect(normalizeMathDelimiters(text)).toBe(text);
  });

  it("keeps two inline $$ on one line inline", () => {
    const text = "$$a$$ and $$b$$";
    expect(normalizeMathDelimiters(text)).toBe(text);
  });

  it("leaves delimiters inside a $$ block alone", () => {
    const text = "$$\nf(x) = 1 \\text{ if \\(x > 0\\)}\n$$";
    expect(normalizeMathDelimiters(text)).toBe(text);
  });

  it.each([
    "As shown \\[1\\] and \\[citation needed\\].",
    "Run find . \\( -name a -o -name b \\) -print",
    "C:\\[temp\\]\\(x86\\) and arr\\[0\\]",
  ])("leaves escaped punctuation that is not math: %s", (text) => {
    expect(normalizeMathDelimiters(text)).toBe(text);
  });

  it("reads an operator next to a digit, or brackets, as math", () => {
    expect(normalizeMathDelimiters("so \\(2x - 1\\) and \\(f(x)\\)")).toBe(
      "so $$2x - 1$$ and $$f(x)$$",
    );
  });

  it("turns a display block in a block quote into a quoted block", () => {
    expect(normalizeMathDelimiters("> \\[\n> x^2\n> \\]")).toBe(
      "> $$\n> x^2\n> $$",
    );
  });

  it("keeps a list item's indentation on a display block's lines", () => {
    expect(normalizeMathDelimiters("1. \\[ a + b \\]")).toBe(
      "1. $$\n   a + b\n   $$",
    );
  });

  it("allows punctuation after a display block", () => {
    expect(normalizeMathDelimiters("\\[\nx^2\n\\].")).toBe("$$\nx^2\n$$");
  });

  it("reads CRLF line endings", () => {
    expect(normalizeMathDelimiters("\\[\r\nx\r\n\\]")).toBe("$$\nx\n$$");
  });

  it("converts a real delimiter after an escaped backslash", () => {
    expect(normalizeMathDelimiters("a \\\\\\(x\\) b")).toBe("a \\\\$$x$$ b");
  });

  it("stays linear on many unclosed brackets", () => {
    // Compared with itself, not a clock: eight times the input must take
    // about eight times as long (a quadratic scan would take ~64 times),
    // however fast the machine or slow the coverage instrumentation.
    const unclosed = (lines: number) =>
      "\\[12\\] reference text\n".repeat(lines).replaceAll("\\]", "");
    const fastest = (text: string) => {
      normalizeMathDelimiters(text);
      let best = Number.POSITIVE_INFINITY;
      for (let run = 0; run < 3; run++) {
        const started = performance.now();
        normalizeMathDelimiters(text);
        best = Math.min(best, performance.now() - started);
      }
      return best;
    };
    const small = fastest(unclosed(250));
    const large = fastest(unclosed(2000));
    expect(large / small).toBeLessThan(24);
  });
});

describe("normalizeMathBlocks", () => {
  it("normalizes each of Streamdown's blocks", () => {
    const blocks = normalizeMathBlocks(
      "Area \\(\\pi r^2\\).\n\n\\[ E = mc^2 \\]\n\n```tex\n\\(x\\)\n```\n",
    );
    expect(blocks.length).toBeGreaterThan(1);
    const text = blocks.join("");
    expect(text).toContain("Area $$\\pi r^2$$.");
    expect(text).toContain("$$\nE = mc^2\n$$");
    expect(text).toContain("```tex\n\\(x\\)\n```");
  });
});
