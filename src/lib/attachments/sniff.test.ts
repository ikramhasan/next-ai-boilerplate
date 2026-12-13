// @vitest-environment node
import { describe, expect, it } from "vitest";
import { checkPdf, sniffFileType } from "@/lib/attachments/sniff";

const bytes = (...parts: (string | number[])[]) =>
  new Uint8Array(
    parts.flatMap((part) =>
      typeof part === "string" ? [...Buffer.from(part, "latin1")] : part,
    ),
  );

const minimalPdf = (body = "", after = "") =>
  bytes(
    `%PDF-1.7\n1 0 obj\n<< /Type /Catalog >>\nendobj\n${body}`,
    `xref\n0 1\ntrailer\n<< /Root 1 0 R >>\nstartxref\n9\n%%EOF\n${after}`,
  );

describe("sniffFileType", () => {
  it.each([
    ["jpeg", [0xff, 0xd8, 0xff, 0xe0, 0, 0x10]],
    ["png", [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0, 0]],
    ["gif", [...Buffer.from("GIF89a")]],
    ["gif", [...Buffer.from("GIF87a")]],
    ["webp", [...Buffer.from("RIFF"), 1, 2, 3, 4, ...Buffer.from("WEBPVP8 ")]],
    ["pdf", [...Buffer.from("%PDF-1.4")]],
  ])("recognises %s by its signature", (type, signature) => {
    expect(sniffFileType(new Uint8Array(signature))).toBe(type);
  });

  it.each([
    ["empty", bytes()],
    ["SVG", bytes('<svg xmlns="http://www.w3.org/2000/svg"><script>')],
    ["SVG with XML prolog", bytes('<?xml version="1.0"?><svg>')],
    ["HTML", bytes("<!doctype html><script>alert(1)</script>")],
    ["HTML with BOM", bytes([0xef, 0xbb, 0xbf], "<html>")],
    ["RIFF that is not WebP", bytes("RIFF\0\0\0\0WAVEfmt ")],
    ["truncated PNG signature", bytes([0x89, 0x50, 0x4e, 0x47])],
    ["image signature not at offset 0", bytes(" ", [0xff, 0xd8, 0xff])],
    ["PDF header not at offset 0", bytes("<html>%PDF-1.7")],
    ["TIFF", bytes([0x49, 0x49, 0x2a, 0x00])],
    ["BMP", bytes("BM")],
  ])("refuses %s", (_label, input) => {
    expect(sniffFileType(input)).toBeNull();
  });
});

describe("checkPdf", () => {
  it("accepts a structurally plausible PDF", () => {
    expect(checkPdf(minimalPdf())).toBe("ok");
  });

  it("accepts trailing whitespace after %%EOF", () => {
    expect(checkPdf(minimalPdf("", "\r\n\n"))).toBe("ok");
  });

  it("refuses a bad header", () => {
    expect(checkPdf(bytes("%PDF-x.y\nstartxref\n0\n%%EOF"))).toBe("invalid");
    expect(checkPdf(bytes("%PDF"))).toBe("invalid");
  });

  it("refuses a truncated PDF (no trailer)", () => {
    const whole = minimalPdf();
    expect(checkPdf(whole.subarray(0, whole.byteLength - 20))).toBe("invalid");
  });

  it("refuses an encrypted PDF", () => {
    expect(
      checkPdf(
        minimalPdf(
          "2 0 obj\n<< /Filter /Standard >>\nendobj\n/Encrypt 2 0 R\n",
        ),
      ),
    ).toBe("encrypted");
  });
});
