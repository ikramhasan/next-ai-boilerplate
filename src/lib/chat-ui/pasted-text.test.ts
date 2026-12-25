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
