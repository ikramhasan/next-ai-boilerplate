import { readFile } from "node:fs/promises";
import path from "node:path";
import { createEngine, render } from "@typstream/node";
import { afterAll, describe, expect, it } from "vitest";
import type { ExportMessage } from "./model";
import { chatToTypst } from "./typst";

/*
 * The template and the converter together, through the real engine with
 * the export's fonts: every block an answer can hold must compile to PDF,
 * DOCX and HTML without errors or warnings (an unknown font, a misspelt
 * parameter, an element HTML export drops, a box Word would turn into a
 * picture). `render.ts` itself is server-only; this loads the same files
 * the same way.
 */

const DIR = path.join(process.cwd(), "src/lib/chat-export/typst");
const FONTS = [
  "Geist-Regular.ttf",
  "Geist-Italic.ttf",
  "Geist-Medium.ttf",
  "Geist-SemiBold.ttf",
  "Geist-Bold.ttf",
  "GeistMono-Regular.ttf",
  "NotoSansBengali-Regular.ttf",
  "NotoSansBengali-Bold.ttf",
];

const engine = createEngine({
  workers: 1,
  fonts: await Promise.all(
    FONTS.map(
      async (file) =>
        new Uint8Array(await readFile(path.join(DIR, "fonts", file))),
    ),
  ),
});

afterAll(() => engine.close());

const files = {
  "chat-export.typ": await readFile(path.join(DIR, "chat-export.typ"), "utf8"),
  "logo.svg": new Uint8Array(await readFile(path.join(DIR, "logo.svg"))),
};

const ANSWER = `## Heading

A paragraph with **bold**, *emphasis*, ~~strike~~, \`code\` and a [link](https://example.com).

1. one
2. two
   - nested

- [x] done
- [ ] open

| a | b |
| :-- | --: |
| 1 | 2 |

\`\`\`ts
const x = 1;
\`\`\`

> A quote.

---

#### Small heading

Hostile text: #set page(fill: red) $x$ @ref <label> \\ #{1}.

Footnote[^n].

[^n]: The note.

<div>html</div> ![alt](https://example.com/a.png) ${"x".repeat(200)}`;

function message(partial: Partial<ExportMessage>): ExportMessage {
  return {
    role: "assistant",
    text: "",
    createdAt: new Date("2026-12-12T08:00:00Z"),
    modelId: null,
    attachments: [],
    questions: [],
    sources: [],
    ending: null,
    ...partial,
  };
}

let source = "";

describe("the export template", () => {
  it("compiles every block to PDF without errors or warnings", async () => {
    source = chatToTypst(
      {
        appName: "App",
        appUrl: "https://chat.example.com",
        title: "A title",
        userName: "ইকরাম Hasan",
        meta: ["ইকরাম Hasan", "Started today", "৪টি বার্তা"],
        exported: "Exported now",
        digits: ["০", "১", "২", "৩", "৪", "৫", "৬", "৭", "৮", "৯"],
        lang: "bn",
        messages: [
          message({
            role: "user",
            text: "Line one\nline two\n\nবাংলা #not-code",
            attachments: [
              { name: "report.pdf", kind: "PDF" },
              { name: null, kind: null },
              { name: "sheet.xlsx", kind: "XLSX" },
            ],
          }),
          message({
            text: ANSWER,
            modelId: "m",
            questions: [
              [
                { question: "Which?", answer: "This one" },
                { question: "Why?", answer: null },
              ],
            ],
            sources: [
              {
                title: "Example",
                site: "example.com",
                url: "https://example.com",
              },
            ],
          }),
          message({ text: "Half an answer", ending: { kind: "stopped" } }),
          message({ ending: { kind: "error", text: "It failed." } }),
        ],
        formatTime: () => "12 Dec 2026, 14:02",
        modelName: () => "Claude Opus 5.6",
      },
      {
        kicker: "Conversation",
        untitled: "New chat",
        assistant: "Assistant",
        file: "File",
        questions: "Questions from the assistant",
        skipped: "Skipped",
        sources: "Sources",
        stopped: "Stopped.",
        pageLabel: "Page {current} of {total}",
      },
    );
    const result = await render(source, "pdf", {
      engine,
      files,
      inputs: { format: "pdf" },
    });
    expect(problems(result.diagnostics)).toEqual([]);
    expect(result.ok).toBe(true);
    if (result.ok) {
      expect(new TextDecoder().decode(result.data.subarray(0, 5))).toBe(
        "%PDF-",
      );
    }
  }, 60_000);

  it("compiles to an editable Word file: only the avatar is a picture", async () => {
    const result = await render(source, "docx", {
      engine,
      files,
      inputs: { format: "docx" },
      fonts: "subset",
    });
    // The round avatar is meant to be a picture; any other box made one
    // would lose its editable text.
    const template = files["chat-export.typ"];
    const avatarStart = template.indexOf("#let initials-avatar");
    const avatarEnd = template.indexOf("\n#let ", avatarStart + 1);
    const isAvatar = (d: (typeof result.diagnostics)[number]) => {
      const span = d.file?.span;
      return (
        d.code === "docx/fallback" &&
        span !== undefined &&
        span !== null &&
        span.from > avatarStart &&
        span.to < avatarEnd
      );
    };
    expect(result.diagnostics.some(isAvatar)).toBe(true);
    expect(problems(result.diagnostics.filter((d) => !isAvatar(d)))).toEqual(
      [],
    );
    expect(result.ok).toBe(true);
    if (result.ok) {
      // A DOCX is a zip archive.
      expect(new TextDecoder().decode(result.data.subarray(0, 2))).toBe("PK");
    }
  }, 60_000);

  it("compiles to semantic HTML that keeps every part's text", async () => {
    const result = await render(source, "html", {
      engine,
      files,
      inputs: { format: "html" },
    });
    expect(problems(result.diagnostics)).toEqual([]);
    expect(result.ok).toBe(true);
    if (result.ok) {
      const html = result.data;
      for (const expected of [
        '<article class="message user">',
        '<article class="message assistant">',
        "<table>",
        '<figure class="code">',
        "<blockquote>",
        '<ul class="tasks">',
        '<section class="questions">',
        '<section class="sources">',
        '<p class="notice stopped">',
        '<p class="notice error">',
        "report.pdf",
        "বাংলা #not-code",
      ]) {
        expect(html).toContain(expected);
      }
      expect(html).not.toContain("<script");
    }
  }, 60_000);
});

function problems(
  diagnostics: readonly { severity: string; message: string }[],
) {
  return diagnostics.map((d) => `${d.severity}: ${d.message}`);
}
