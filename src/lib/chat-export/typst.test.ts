import { describe, expect, it } from "vitest";
import type { ExportMessage } from "./model";
import {
  breakLongWords,
  chatToTypst,
  initialsOf,
  markdownToTypst,
  plainTextToTypst,
  type TypstChat,
  type TypstLabels,
  typstString,
} from "./typst";

const STRING = /"(?:[^"\\]|\\.)*"/g;

/** The source with every string literal removed: what Typst runs as code. */
function code(source: string): string {
  return source.replace(STRING, '""');
}

/** Every identifier the generated code calls or names. */
function identifiers(source: string): Set<string> {
  return new Set(code(source).match(/[A-Za-z_][A-Za-z0-9_.-]*/g) ?? []);
}

const ALLOWED = new Set([
  // Typst's own elements and values.
  "par",
  "strong",
  "emph",
  "strike",
  "raw",
  "link",
  "linebreak",
  "parbreak",
  "heading",
  "level",
  "outlined",
  "false",
  "true",
  "none",
  "quote",
  "block",
  "list",
  "enum",
  "tight",
  "start",
  "table",
  "table.header",
  "columns",
  "align",
  "left",
  "center",
  "right",
  "lang",
  "super",
  "h",
  "em",
  // The template's.
  "rule",
  "tasks",
  "user-message",
  "assistant-message",
  "attachments",
  "questions",
  "sources",
  "stopped-notice",
  "error-notice",
  "name",
  "initials",
  "time",
  "model",
  "label",
  "skipped",
  "question",
  "answer",
  "title",
  "site",
  "url",
  "import",
  "show",
  "chat-export.with",
  "app-name",
  "app-url",
  "kicker",
  "meta",
  "exported",
  "page-label",
  "digits",
]);

const HOSTILE = [
  "#set page(fill: red) #panic(1)",
  '#import "/etc/passwd"',
  '$x^2$ @label <tag> \\ #{1+1} #read("x")',
  '"; panic(); "',
  "```typ\n#panic()\n```",
  '`#eval("1")`',
  "[click](javascript:alert(1)) <script>alert(1)</script>",
  "| #a | b |\n| - | - |\n| #c | d |",
  "- [ ] #todo\n- [x] done",
].join("\n\n");

describe("typstString", () => {
  it("escapes what ends or changes a string, and drops control characters", () => {
    expect(typstString('a "b" \\c\nd\te\u0000\u001b\u007f')).toBe(
      '"a \\"b\\" \\\\c\\nd\\te"',
    );
  });

  it("keeps any other text as is", () => {
    expect(typstString("বাংলা #$@<> 😀")).toBe('"বাংলা #$@<> 😀"');
  });
});

describe("markdownToTypst", () => {
  it("never turns text into code, however it is written", () => {
    const source = markdownToTypst(HOSTILE);
    for (const name of identifiers(source)) {
      expect(ALLOWED, `unexpected identifier ${name}`).toContain(name);
    }
    expect(code(source)).not.toMatch(/[#$@<>]/);
  });

  it("writes paragraphs, emphasis, code and links as Typst elements", () => {
    expect(
      markdownToTypst("Hello **bold** *it* ~~gone~~ `x` [a](https://e.com)"),
    ).toBe(
      'par({ "Hello "; strong("bold"); " "; emph("it"); " "; strike("gone"); " "; raw("x"); " "; link("https://e.com", "a") })',
    );
  });

  it("keeps only web and mail links", () => {
    expect(markdownToTypst("[a](javascript:alert(1)) [b](mailto:x@y.z)")).toBe(
      'par({ "a"; " "; link("mailto:x@y.z", "b") })',
    );
  });

  it("writes lists, task lists and nested lists", () => {
    expect(markdownToTypst("1. one\n2. two")).toBe(
      'enum(tight: true, start: 1, "one", "two")',
    );
    expect(markdownToTypst("3. three")).toBe(
      'enum(tight: true, start: 3, "three")',
    );
    expect(markdownToTypst("- [x] done\n- [ ] open")).toBe(
      'tasks((true, "done"), (false, "open"))',
    );
    expect(markdownToTypst("- a\n  - b")).toBe(
      'list(tight: true, { "a"; list(tight: true, "b") })',
    );
  });

  it("writes tables with their alignment, padding short rows", () => {
    expect(markdownToTypst("| a | b |\n| :-: | --: |\n| 1 |")).toBe(
      'table(columns: 2, align: (center, right,), table.header("a", "b"), "1", [])',
    );
  });

  it("writes code blocks with a safe language name only", () => {
    expect(markdownToTypst("```SQL\nselect 1;\n```")).toBe(
      'raw(block: true, lang: "sql", "select 1;")',
    );
    expect(markdownToTypst('```a"b\nx\n```')).toBe(
      'raw(block: true, lang: none, "x")',
    );
  });

  it("writes headings (at most level 4), quotes and rules", () => {
    expect(markdownToTypst("###### Deep")).toBe(
      'heading(level: 4, outlined: false, "Deep")',
    );
    expect(markdownToTypst("> quoted\n\n---")).toBe(
      '{ quote(block: true, par("quoted")); rule() }',
    );
  });

  it("writes raw HTML as its text", () => {
    expect(markdownToTypst("<div>hi</div>")).toBe('par("<div>hi</div>")');
  });

  it("flattens structure nested deeper than Typst allows", () => {
    const deep = `${"> ".repeat(60)}bottom`;
    const source = markdownToTypst(deep);
    expect(source).toContain("bottom");
    expect((source.match(/quote\(/g) ?? []).length).toBeLessThan(30);
  });
});

describe("plainTextToTypst", () => {
  it("keeps the user's line breaks and paragraphs, and reads nothing as Markdown", () => {
    expect(plainTextToTypst("**a**\nb\n\n# c")).toBe(
      '{ par({ "**a**"; linebreak(); "b" }); par("# c") }',
    );
  });
});

describe("plainTextToTypst quotes", () => {
  it("draws the passages a message replies to as quotes", () => {
    expect(plainTextToTypst("> a\n> b\n\nWhy?")).toBe(
      '{ quote(block: true, par({ "a"; linebreak(); "b" })); par("Why?") }',
    );
  });
});

describe("breakLongWords", () => {
  it("lets very long words break, and leaves normal text alone", () => {
    expect(breakLongWords("short words stay")).toBe("short words stay");
    const broken = breakLongWords("x".repeat(45));
    expect(broken.replaceAll("\u200b", "")).toBe("x".repeat(45));
    expect(broken.split("\u200b").map((part) => part.length)).toEqual([
      20, 20, 5,
    ]);
  });

  it("never splits a character made of several code points", () => {
    const family = "👨‍👩‍👧";
    const broken = breakLongWords(family.repeat(40));
    for (const part of broken.split("\u200b")) {
      expect(part.replaceAll(family, "")).toBe("");
    }
  });
});

describe("initialsOf", () => {
  it("takes the first and last word's first letters", () => {
    expect(initialsOf("Ada King Lovelace")).toBe("AL");
    expect(initialsOf("ada")).toBe("A");
    // Whole characters: "হা" is one, a consonant with its vowel sign.
    expect(initialsOf("ইকরাম হাসান")).toBe("ইহা");
    expect(initialsOf("  ")).toBe("?");
  });
});

const LABELS: TypstLabels = {
  kicker: "Conversation",
  untitled: "New chat",
  assistant: "Assistant",
  file: "File",
  questions: "Questions from the assistant",
  skipped: "Skipped",
  sources: "Sources",
  stopped: "Stopped.",
  pageLabel: "Page {current} of {total}",
};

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

function chat(messages: ExportMessage[]): TypstChat {
  return {
    appName: "App",
    appUrl: "https://chat.example.com",
    title: 'A "title" #with code',
    userName: "Ada Lovelace",
    meta: ["Ada Lovelace", "3 messages"],
    exported: "Exported today",
    digits: null,
    lang: "en",
    messages,
    formatTime: () => "12 Dec, 08:00",
    modelName: (id) => (id === "claude-opus-5-6" ? "Claude Opus 5.6" : null),
  };
}

describe("chatToTypst", () => {
  it("writes the header settings and one call per message", () => {
    const source = chatToTypst(
      chat([
        message({
          role: "user",
          text: "Hi #there",
          attachments: [
            { name: "a.pdf", kind: "PDF" },
            { name: null, kind: null },
          ],
        }),
        message({ text: "**Hello**", modelId: "claude-opus-5-6" }),
        message({ text: "" }),
      ]),
      LABELS,
    );
    expect(source).toContain(
      'app-url: link("https://chat.example.com", "chat.example.com")',
    );
    expect(source).toContain('title: "A \\"title\\" #with code"');
    expect(source).toContain(
      'attachments: attachments(("a.pdf", "PDF"), ("File", none),)',
    );
    expect(source).toContain('initials: "AL"');
    expect(source).toContain('model: "Claude Opus 5.6"');
    // The empty answer has nothing to show.
    expect(source.match(/#assistant-message/g)).toHaveLength(1);
    for (const name of identifiers(source)) {
      expect(ALLOWED, `unexpected identifier ${name}`).toContain(name);
    }
  });

  it("writes questions, sources and how an answer ended", () => {
    const source = chatToTypst(
      chat([
        message({
          questions: [[{ question: "Q?", answer: null }]],
          sources: [{ title: "", site: "e.com", url: "https://e.com/a" }],
          ending: { kind: "stopped" },
        }),
        message({ ending: { kind: "error", text: "Overloaded." } }),
      ]),
      LABELS,
    );
    expect(source).toContain('(question: "Q?", answer: none)');
    expect(source).toContain(
      '(title: "e.com", site: "e.com", url: "https://e.com/a")',
    );
    expect(source).toContain('stopped-notice("Stopped.")');
    expect(source).toContain('error-notice("Overloaded.")');
  });
});
