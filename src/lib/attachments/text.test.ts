import { describe, expect, it } from "vitest";
import { capText, decodeText } from "@/lib/attachments/text";

const bytes = (...parts: (string | number[])[]) =>
  new Uint8Array(
    parts.flatMap((part) =>
      typeof part === "string" ? [...Buffer.from(part)] : part,
    ),
  );

const utf8Length = (text: string) => Buffer.byteLength(text);

describe("decodeText", () => {
  it("decodes UTF-8, keeping line endings", () => {
    expect(decodeText(bytes("a,b\r\nc,d\r\n"))).toEqual({
      ok: true,
      text: "a,b\r\nc,d\r\n",
    });
    expect(decodeText(bytes("naïve — 日本語 😀\n"))).toEqual({
      ok: true,
      text: "naïve — 日本語 😀\n",
    });
  });

  it("drops a UTF-8 byte order mark", () => {
    expect(decodeText(bytes([0xef, 0xbb, 0xbf], "x,y"))).toEqual({
      ok: true,
      text: "x,y",
    });
  });

  it("decodes UTF-16 when a byte order mark says so", () => {
    const le = new Uint8Array([0xff, 0xfe, ...Buffer.from("é,ü\n", "utf16le")]);
    expect(decodeText(le)).toEqual({ ok: true, text: "é,ü\n" });
    const be = new Uint8Array([
      0xfe,
      0xff,
      ...Buffer.from("é,ü\n", "utf16le").swap16(),
    ]);
    expect(decodeText(be)).toEqual({ ok: true, text: "é,ü\n" });
  });

  it("falls back to Windows-1252 for text that is not UTF-8", () => {
    // "Café – 5 €" as Windows-1252.
    const text = bytes("Caf", [0xe9, 0x20, 0x96, 0x20], "5 ", [0x80]);
    expect(decodeText(text)).toEqual({ ok: true, text: "Café – 5 €" });
  });

  it("allows tab, form feed, LF and CR", () => {
    expect(decodeText(bytes("a\tb\fc\r\n")).ok).toBe(true);
  });

  it.each([
    ["NUL bytes, even as valid UTF-8", bytes([0, 0, 0, 0])],
    ["a binary header", bytes([0x7f, 0x45, 0x4c, 0x46, 2, 1, 1, 0])],
    ["control characters", bytes("text", [0x1b], "[31m")],
    ["a broken UTF-16 file", new Uint8Array([0xff, 0xfe, 0x00, 0xd8])],
    ["a broken UTF-8 file behind a BOM", bytes([0xef, 0xbb, 0xbf, 0xc3])],
  ])("refuses %s", (_label, input) => {
    expect(decodeText(input)).toEqual({ ok: false, code: "not_text" });
  });

  it("calls whitespace-only text empty", () => {
    expect(decodeText(bytes(" \r\n\t\n"))).toEqual({
      ok: false,
      code: "empty",
    });
    expect(decodeText(bytes([0xef, 0xbb, 0xbf]))).toEqual({
      ok: false,
      code: "empty",
    });
  });
});

describe("capText", () => {
  it("leaves text that fits alone", () => {
    expect(capText("a\nb\n", 1000)).toEqual({
      text: "a\nb\n",
      truncated: false,
    });
  });

  it("cuts at the last whole line and says how much is shown", () => {
    const lines = Array.from(
      { length: 1000 },
      (_, index) => `line ${index + 1}`,
    );
    const text = `${lines.join("\n")}\n`;
    const capped = capText(text, 2000);
    expect(capped.truncated).toBe(true);
    expect(utf8Length(capped.text)).toBeLessThanOrEqual(2000);
    const out = capped.text.split("\n");
    const marker = out.at(-2) ?? "";
    expect(out.at(-1)).toBe("");
    const shown = out.slice(0, -2);
    expect(shown).toEqual(lines.slice(0, shown.length));
    expect(marker).toBe(
      `[Cut: this file is too long to read in full. Lines 1 to ${shown.length} of 1000 are shown.]`,
    );
  });

  it("counts a last line without a line feed", () => {
    const text = `${"x".repeat(300)}\n${"y".repeat(300)}\nend`;
    expect(capText(text, 600).text).toBe(
      `${"x".repeat(300)}\n[Cut: this file is too long to read in full. Lines 1 to 1 of 3 are shown.]\n`,
    );
  });

  it("cuts a single long line at a code point boundary", () => {
    const text = "😀".repeat(1000);
    const capped = capText(text, 1000);
    expect(capped.truncated).toBe(true);
    expect(utf8Length(capped.text)).toBeLessThanOrEqual(1000);
    const [kept, marker] = capped.text.split("\n");
    expect(kept?.isWellFormed()).toBe(true);
    expect(kept).toMatch(/^(😀)+$/u);
    expect(marker).toBe(
      "[Cut: this file is too long to read in full. Only the start of line 1 of 1 is shown.]",
    );
  });

  it("is deterministic", () => {
    const text = "abc\n".repeat(10_000);
    expect(capText(text, 5000)).toEqual(capText(text, 5000));
  });
});
