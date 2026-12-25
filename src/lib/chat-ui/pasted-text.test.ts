// @vitest-environment jsdom
import { beforeEach, describe, expect, it } from "vitest";
import { MAX_MESSAGE_CHARS } from "@/lib/ai/limits";
import { MAX_TEXT_BYTES, MAX_UPLOAD_BYTES } from "@/lib/attachments/limits";
import {
  dropPaste,
  forgetChatDraft,
  forgetPastes,
  keepPaste,
  PASTE_FILE_CHARS,
  pasteBecomesFile,
  pastedFormat,
  readPastes,
} from "./pasted-text";

describe("pasteBecomesFile", () => {
  it("starts at the threshold", () => {
    expect(pasteBecomesFile("x".repeat(PASTE_FILE_CHARS - 1))).toBe(false);
    expect(pasteBecomesFile("x".repeat(PASTE_FILE_CHARS))).toBe(true);
  });

  it("leaves what the server refuses as text", () => {
    expect(pasteBecomesFile(" \n".repeat(PASTE_FILE_CHARS))).toBe(false);
    expect(pasteBecomesFile(`\u001b[31m${"x".repeat(PASTE_FILE_CHARS)}`)).toBe(
      false,
    );
    expect(pasteBecomesFile("x".repeat(MAX_UPLOAD_BYTES + 1))).toBe(false);
  });

  it("leaves text a file would cut and a message would not", () => {
    // Three bytes a character: over the file's bytes, within a message.
    const fits = "\u0995".repeat(Math.floor(MAX_TEXT_BYTES / 3));
    expect(pasteBecomesFile(fits)).toBe(true);
    expect(pasteBecomesFile(`${fits}\u0995\u0995`)).toBe(false);
    // Too long for a message either way: the file holds the most.
    expect(pasteBecomesFile("\u0995".repeat(MAX_MESSAGE_CHARS + 1))).toBe(true);
  });
});

describe("pastedFormat", () => {
  it.each([
    ["json", '{\n  "a": [1, 2]\n}\n'],
    ["json", '  [{"a": 1}]'],
    ["html", "<!DOCTYPE html>\n<html><body>Hi</body></html>"],
    ["html", '<!-- saved --><!-- twice -->\n<html lang="en"></html>'],
    ["html", '<?xml version="1.0"?>\n<!DOCTYPE html><html></html>'],
    ["xml", '<?xml version="1.0"?>\n<feed><entry/></feed>'],
    ["md", "# Title\n\nWords.\n\n## Part\n\n- one\n- two\n"],
    ["md", "## Run\n\n```sh\n#!/bin/sh\nmake\n```\n"],
    ["md", "Read [the docs](https://example.com), **now**."],
    ["md", "| a | b |\n| --- | --- |\n\n```ts\nlet a;\n```\n"],
  ])("knows %s", (format, text) => {
    expect(pastedFormat(text)).toBe(format);
  });

  it.each([
    ["prose", "Dear all,\n\nPlease read this.\n"],
    ["a plain list", "Buy:\n- milk\n- eggs\n"],
    ["broken JSON", '{"a": 1,'],
    ["a log line that starts like JSON", "[info] started\n[info] ready\n"],
    [
      "Python",
      "# Setup\nimport os\n\n## Run\ndef f(*a, **k):\n    return g(**a, **k)\n",
    ],
    ["a shell script", "#!/bin/sh\n# Build\nmake\n"],
    ["YAML", "# CI\non: push\njobs:\n  - build\n  - test\n"],
    [
      "YAML with a comment of its own",
      "# Deploy workflow\n\non: push\nbranches:\n- main\n",
    ],
    [
      "Python with bullets",
      '"""Does:\n- one\n- two\n"""\n\n# Constants\n\nA = 1\n',
    ],
    ["Python powers", "# Constants\n\nA = 2**3 + 4**2\nf(**a,**b)\n"],
    ["a script with sections", "#!/bin/sh\n# Setup\n\n## Build\n\nmake\n"],
    [
      "a commit",
      "commit 1a2b\n\n    Notes\n\ndiff --git a/x.md b/x.md\n- **a**\n+ **b**\n",
    ],
    [
      "a diff of Markdown",
      "diff --git a/x.md b/x.md\n--- a/x.md\n+++ b/x.md\n- **a**\n+ **b**\n",
    ],
    ["JSX", "export const A = () => <html className='x' />;\n"],
  ])("leaves %s as text", (_label, text) => {
    expect(pastedFormat(text)).toBe("txt");
  });

  it("does not parse very long JSON to name it", () => {
    expect(pastedFormat(`[${"1,".repeat(900_000)}1]`)).toBe("json");
    expect(pastedFormat(`[${"1,".repeat(1_000_000)}1]`)).toBe("txt");
  });

  it("stays quick on text built to be slow", () => {
    const started = performance.now();
    for (const part of ["<!--", "[", "**a", "# x\n", "<!-- -->", " ", "|"]) {
      pastedFormat(part.repeat(200_000));
    }
    expect(performance.now() - started).toBeLessThan(2000);
  });
});

describe("pastes kept on the device", () => {
  beforeEach(() => {
    localStorage.clear();
    forgetPastes();
  });

  const paste = (id: string, text: string, at = 0) => ({
    id,
    name: `${id}.txt`,
    at,
    size: text.length,
    text,
  });

  it("reads back what was kept, per chat and in order", () => {
    keepPaste("a", paste("2", "two", 2));
    keepPaste("a", paste("1", "one", 1));
    forgetPastes();
    expect(readPastes("a").map(({ id }) => id)).toEqual(["1", "2"]);
    expect(readPastes("b")).toEqual([]);
    dropPaste("a", "1");
    expect(readPastes("a").map(({ id }) => id)).toEqual(["2"]);
  });

  it("stores two million characters over all chats, the rest in memory", () => {
    const long = "x".repeat(900_000);
    for (const chat of ["a", "b", "c"]) {
      keepPaste(chat, paste("1", long));
    }
    expect(readPastes("c")[0]?.text).toBe(long);
    forgetPastes();
    expect(readPastes("b")[0]?.text).toBe(long);
    // Neither its text nor an upload: nothing to bring back.
    expect(readPastes("c")).toEqual([]);
  });

  it("forgets a deleted chat's draft, replies and pastes only", () => {
    localStorage.setItem("chat-draft:a", "typed");
    localStorage.setItem("chat-draft:a:replies", "[]");
    localStorage.setItem("chat-draft:ab", "typed");
    keepPaste("a", paste("1", "one"));
    forgetChatDraft("a");
    expect(readPastes("a")).toEqual([]);
    expect(Object.keys(localStorage)).toEqual(["chat-draft:ab"]);
  });

  it("survives anything else under its key", () => {
    localStorage.setItem("chat-draft:a:paste:1", '{"id":1}');
    localStorage.setItem("chat-draft:a:paste:2", "{");
    expect(readPastes("a")).toEqual([]);
  });
});
