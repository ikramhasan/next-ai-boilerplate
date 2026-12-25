import { describe, expect, it } from "vitest";
import type { ChatMessageStatus, ChatUIMessage } from "@/lib/ai/chat/types";
import { chatToMarkdown, type MarkdownLabels } from "./markdown";
import {
  type ChatExportMessage,
  type ExportMessage,
  exportFilename,
  exportMessages,
} from "./model";

const LABELS: MarkdownLabels = {
  untitled: "New chat",
  user: "You",
  assistant: "Assistant",
  attachments: "Attachments",
  file: "File",
  question: "Question",
  answer: "Answer",
  skipped: "Skipped",
  sources: "Sources",
  stopped: "Stopped.",
};

const read = (messages: ChatExportMessage[]): ExportMessage[] =>
  exportMessages(
    messages,
    (message) => `Failed: ${message.metadata?.error?.kind ?? "generic"}`,
  );

function entry(
  role: "user" | "assistant",
  parts: unknown[],
  status: ChatMessageStatus = "completed",
  metadata: ChatUIMessage["metadata"] = {},
): ChatExportMessage {
  return {
    message: {
      id: crypto.randomUUID(),
      role,
      parts: parts as ChatUIMessage["parts"],
      metadata,
    },
    status,
    createdAt: new Date("2026-12-12T14:02:00Z"),
  };
}

describe("chatToMarkdown", () => {
  it("leaves out the memory snapshot and the memory tools", () => {
    const markdown = chatToMarkdown(
      {
        title: "Weekend",
        messages: read([
          entry("user", [
            {
              type: "data-memory",
              data: {
                text: "<saved_memories>\n[k3f9a2] Has a knee injury.\n</saved_memories>",
              },
            },
            { type: "text", text: "Plan my weekend." },
          ]),
          entry("assistant", [
            {
              type: "tool-saveMemory",
              toolCallId: "call_1",
              state: "output-available",
              input: { content: "Likes hiking." },
              output: { saved: true, id: "p81xzq", replaced: false },
            },
            {
              type: "tool-deleteMemory",
              toolCallId: "call_2",
              state: "output-available",
              input: { id: "k3f9a2" },
              output: {
                deleted: true,
                id: "k3f9a2",
                content: "Has a knee injury.",
              },
            },
            { type: "text", text: "A gentle walk on Saturday." },
          ]),
        ]),
      },
      LABELS,
    );
    expect(markdown).toBe(
      `${[
        "# Weekend",
        "## You\n\nPlan my weekend.",
        "## Assistant\n\nA gentle walk on Saturday.",
      ].join("\n\n---\n\n")}\n`,
    );
  });

  it("writes the title and each message's text under its role", () => {
    const markdown = chatToMarkdown(
      {
        title: "Plan a *trip*",
        messages: read([
          entry("user", [{ type: "text", text: "Where to go?" }]),
          entry("assistant", [
            { type: "reasoning", text: "secret thoughts" },
            { type: "text", text: "**Lisbon**, then Porto." },
          ]),
        ]),
      },
      LABELS,
    );
    expect(markdown).toBe(
      `${[
        "# Plan a \\*trip\\*",
        "## You\n\nWhere to go?",
        "## Assistant\n\n**Lisbon**, then Porto.",
      ].join("\n\n---\n\n")}\n`,
    );
    expect(markdown).not.toContain("secret thoughts");
  });

  it("falls back to the untitled label", () => {
    expect(chatToMarkdown({ title: null, messages: [] }, LABELS)).toBe(
      "# New chat\n",
    );
  });

  it("names attachments without linking them", () => {
    const markdown = chatToMarkdown(
      {
        title: "Files",
        messages: read([
          entry("user", [
            { type: "text", text: "Read these" },
            {
              type: "file",
              mediaType: "application/pdf",
              url: "/api/attachments/00000000-0000-4000-8000-000000000001",
              filename: "report_[final].pdf",
            },
            { type: "file", mediaType: "image/webp", url: "/x" },
          ]),
        ]),
      },
      LABELS,
    );
    expect(markdown).toContain("*Attachments:* report\\_\\[final\\].pdf, File");
    expect(markdown).not.toContain("/api/attachments");
  });

  it("leaves out tool activity but keeps answered questions and sources", () => {
    const markdown = chatToMarkdown(
      {
        title: "Mixed",
        messages: read([
          entry("assistant", [
            {
              type: "tool-currentTime",
              toolCallId: "t1",
              state: "output-available",
              input: {},
              output: { iso: "2026-01-01T00:00:00Z" },
            },
            {
              type: "tool-callServerTool",
              toolCallId: "m1",
              state: "output-available",
              input: { server: "Payroll", tool: "raise_salary" },
              output: { outcome: "done", text: "secret figures" },
            },
            {
              type: "tool-askUser",
              toolCallId: "q1",
              state: "output-available",
              input: { questions: [] },
              output: {
                status: "answered",
                answers: [
                  {
                    id: "a",
                    question: "Which city?",
                    status: "answered",
                    selected: [{ id: "l", label: "Lisbon" }],
                    text: "and Porto",
                  },
                  { id: "b", question: "Budget?", status: "skipped" },
                ],
              },
            },
            {
              type: "tool-searchWeb",
              toolCallId: "s1",
              state: "output-available",
              input: { query: "lisbon" },
              output: {
                query: "lisbon",
                results: [
                  {
                    title: "Visit Lisbon",
                    url: "https://example.com/a (b)",
                    site: "Example",
                    snippet: "",
                  },
                ],
              },
            },
            { type: "text", text: "Here you go." },
          ]),
        ]),
      },
      LABELS,
    );
    expect(markdown).not.toContain("2026-01-01");
    expect(markdown).not.toMatch(/Payroll|raise_salary|secret figures/);
    expect(markdown).toContain(
      "> **Question:** Which city?\n>\n> **Answer:** Lisbon, and Porto",
    );
    expect(markdown).toContain(
      "> **Question:** Budget?\n>\n> **Answer:** *Skipped*",
    );
    expect(markdown).toContain(
      "**Sources**\n\n1. [Visit Lisbon](https://example.com/a%20%28b%29)",
    );
  });

  it("marks stopped and failed answers", () => {
    const markdown = chatToMarkdown(
      {
        title: "Ends",
        messages: read([
          entry("assistant", [{ type: "text", text: "Half" }], "stopped"),
          entry("assistant", [{ type: "text", text: "Cut" }], "completed", {
            status: "completed",
            finishReason: "length",
          }),
          entry("assistant", [], "failed", {
            error: { kind: "overloaded", message: "x" },
          }),
        ]),
      },
      LABELS,
    );
    expect(markdown).toContain("Half\n\n*Stopped.*");
    expect(markdown).toContain("Cut\n\n*Stopped.*");
    expect(markdown).toContain("## Assistant\n\n> Failed: overloaded");
  });

  it("skips messages with nothing to show", () => {
    const markdown = chatToMarkdown(
      {
        title: "Empty",
        messages: read([
          entry("assistant", [{ type: "reasoning", text: "…" }]),
        ]),
      },
      LABELS,
    );
    expect(markdown).toBe("# Empty\n");
  });
});

describe("exportFilename", () => {
  it("keeps the title, without characters file systems refuse", () => {
    expect(exportFilename('a/b: "c"?', "Chat", "md")).toBe("a b c.md");
    expect(exportFilename("বাংলা চ্যাট", "Chat", "md")).toBe("বাংলা চ্যাট.md");
  });

  it("falls back for empty or dot-only titles", () => {
    expect(exportFilename(null, "Chat", "md")).toBe("Chat.md");
    expect(exportFilename(" ... ", "Chat", "md")).toBe("Chat.md");
  });

  it("caps long titles", () => {
    expect(exportFilename("x".repeat(500), "Chat", "md")).toBe(
      `${"x".repeat(80)}.md`,
    );
  });
});
