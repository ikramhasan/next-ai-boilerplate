import { describe, expect, it } from "vitest";
import { isMarkdownTooCostly } from "./markdown-cost";

describe("isMarkdownTooCostly", () => {
  it.each([
    ["tangled emphasis", "*a_ ".repeat(4000)],
    ["marks of two kinds in turn", "*~".repeat(8000)],
    ["brackets that close nothing", "a b c ]".repeat(3000)],
    ["backticks", "`` \\".repeat(4000)],
    ["blocks of nothing", "\n\n?".repeat(8000)],
    ["underlined headings", "=\n".repeat(8000)],
    ["closing brackets", "]".repeat(16_000)],
    ["nested quotes", "> ".repeat(8000)],
    ["nested lists", "1. ".repeat(500)],
    ["comments that never end", "a <!--".repeat(4000)],
    ["instructions that never end", "a<?".repeat(6000)],
    ["links that never end", "[a](b (".repeat(3000)],
    [
      "emphasis after a fence in a list",
      `- a\n  \`\`\`\n${"*a_ ".repeat(4000)}`,
    ],
    [
      "emphasis after a fence in HTML",
      `<pre>\n\`\`\`\n</pre>\n\n${"*a_ ".repeat(4000)}`,
    ],
  ])("refuses %s", (_name, text) => {
    expect(isMarkdownTooCostly(text)).toBe(true);
  });

  it.each([
    [
      "prose",
      "A **bold** claim and a [link](https://example.com).\n\n".repeat(2000),
    ],
    ["a tight list", "- **a** b\n".repeat(600)],
    ["plain text", "word ".repeat(50_000)],
    [
      "long code",
      `Here:\n\`\`\`json\n${'  "a_b_c_d": "**",\n'.repeat(5000)}\`\`\`\nDone.`,
    ],
    ["many links", "- [a](https://example.com/a)\n".repeat(400)],
    [
      "a wide table of bold cells",
      `|${"a|".repeat(100)}\n|${"-|".repeat(100)}\n${`|${"**a**|".repeat(100)}\n`.repeat(30)}`,
    ],
  ])("takes %s", (_name, text) => {
    expect(isMarkdownTooCostly(text)).toBe(false);
  });

  it("does not take a block for a table because it looks like one", () => {
    // More bars in the first line than the second: Markdown reads a paragraph.
    expect(
      isMarkdownTooCostly(`a | b | c\n--|--\n${"*a_ ".repeat(4000)}`),
    ).toBe(true);
    expect(isMarkdownTooCostly(`\\| b\n--|\n${"*a_\n".repeat(4000)}`)).toBe(
      true,
    );
  });
});
