import { describe, expect, it } from "vitest";
import type { ChatUIMessage } from "@/lib/ai/chat/types";
import { answerLine, plainLine, questionLine } from "./turn-preview";

function message(
  id: string,
  role: "user" | "assistant",
  parts: ChatUIMessage["parts"],
): ChatUIMessage {
  return { id, role, parts };
}
const text = (value: string) => ({ type: "text" as const, text: value });

describe("plainLine", () => {
  it("drops Markdown's marks and keeps its words", () => {
    expect(
      plainLine(
        "## Title\n\n- **One** and `two`\n1. [Docs](https://a.test/x)\n\n```ts\nconst a = 1;\n```",
      ),
    ).toBe("Title One and two Docs const a = 1;");
  });

  it("drops a table's rule and leaves ordinary text alone", () => {
    expect(plainLine("| a | b |\n| --- | --- |\n| 1 | 2 |")).toBe(
      "| a | b | | 1 | 2 |",
    );
    expect(plainLine("snake_case costs 3 * 4 - 2 * 5")).toBe(
      "snake_case costs 3 * 4 - 2 * 5",
    );
    expect(plainLine("an *italic* word")).toBe("an italic word");
  });
});

describe("plainLine on long rules", () => {
  it.each([
    ["a psql rule", `${"-".repeat(300)}+--`],
    ["a wide table's rule", `|${`${"-".repeat(26)}|`.repeat(12)}--|`],
    ["a rule that ends in a word", `${"-".repeat(400)}x`],
  ])("reads %s at once", (_name, rule) => {
    const started = performance.now();
    plainLine(`a\n${rule}\nb`);
    expect(performance.now() - started).toBeLessThan(100);
  });
});

describe("questionLine", () => {
  it("never cuts a character in half", () => {
    const line = questionLine(
      message("q", "user", [text(`x${"😀".repeat(200)}`)]),
    );
    expect(line.isWellFormed()).toBe(true);
  });

  it("leaves out quoted passages", () => {
    expect(
      questionLine(message("q", "user", [text("> a passage\n\nWhy\nso?")])),
    ).toBe("Why so?");
  });

  it("names the files of a message without words", () => {
    const file = {
      type: "file" as const,
      mediaType: "application/pdf",
      url: "app-attachment://1",
      filename: "report.pdf",
    };
    expect(questionLine(message("q", "user", [file]))).toBe("report.pdf");
  });
});

describe("answerLine", () => {
  const question = message("q", "user", [text("Hi")]);

  it("is the last thing the answer says", () => {
    const answer = message("a", "assistant", [
      text("Let me check."),
      text("It is **noon**."),
    ]);
    expect(answerLine([question, answer], "q")).toBe("It is noon.");
  });

  it("is empty without an answer", () => {
    expect(answerLine([question], "q")).toBe("");
    expect(answerLine([question, message("q2", "user", [])], "q")).toBe("");
    expect(answerLine([], "gone")).toBe("");
  });
});
