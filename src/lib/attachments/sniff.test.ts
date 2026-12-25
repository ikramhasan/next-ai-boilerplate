import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import {
  checkPdf,
  type Detection,
  detectFileType,
  isEncryptedOfficeFile,
} from "@/lib/attachments/sniff";
import { buildOfficeShell, buildZip } from "@/lib/attachments/test-zip";

const bytes = (...parts: (string | number[])[]) =>
  new Uint8Array(
    parts.flatMap((part) =>
      typeof part === "string" ? [...Buffer.from(part, "latin1")] : part,
    ),
  );

const fixture = (name: string) =>
  new Uint8Array(readFileSync(`test-fixtures/attachments/${name}`));

const minimalPdf = (body = "", after = "") =>
  bytes(
    `%PDF-1.7\n1 0 obj\n<< /Type /Catalog >>\nendobj\n${body}`,
    `xref\n0 1\ntrailer\n<< /Root 1 0 R >>\nstartxref\n9\n%%EOF\n${after}`,
  );

/** The detection without the ZIP directory or decoded text. */
function summary(detection: Detection) {
  if (!detection.ok) {
    return detection.code;
  }
  return "format" in detection
    ? `${detection.kind}:${detection.format}`
    : detection.kind;
}

/** A Compound File with one directory entry named `name` (a stream). */
function compoundFile(name: string): Uint8Array {
  const file = Buffer.alloc(1024);
  Buffer.from([0xd0, 0xcf, 0x11, 0xe0, 0xa1, 0xb1, 0x1a, 0xe1]).copy(file);
  const entry = 512 + 128; // the second directory slot
  const encoded = Buffer.from(name, "utf16le");
  encoded.copy(file, entry);
  file.writeUInt16LE(encoded.byteLength + 2, entry + 64);
  file.writeUInt8(2, entry + 66);
  return new Uint8Array(file);
}

describe("detectFileType", () => {
  it.each([
    ["jpeg", [0xff, 0xd8, 0xff, 0xe0, 0, 0x10]],
    ["png", [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0, 0]],
    ["gif", [...Buffer.from("GIF89a")]],
    ["gif", [...Buffer.from("GIF87a")]],
    ["webp", [...Buffer.from("RIFF"), 1, 2, 3, 4, ...Buffer.from("WEBPVP8 ")]],
  ])("recognises %s by its signature", (format, signature) => {
    expect(summary(detectFileType(new Uint8Array(signature), "x.bin"))).toBe(
      `image:${format}`,
    );
  });

  it("recognises a PDF by its signature, whatever its name", () => {
    expect(summary(detectFileType(minimalPdf(), "notes.csv"))).toBe("pdf");
  });

  it.each([
    ["report.docx", "office:docx"],
    ["deck.pptx", "office:pptx"],
    ["sales.xlsx", "office:xlsx"],
  ])("recognises the sample %s", (name, expected) => {
    expect(summary(detectFileType(fixture(name), name))).toBe(expected);
  });

  it("takes Office formats from the parts inside, not the name", () => {
    expect(summary(detectFileType(fixture("deck.pptx"), "report.docx"))).toBe(
      "office:pptx",
    );
    expect(summary(detectFileType(fixture("report.docx"), "report.pdf"))).toBe(
      "office:docx",
    );
    expect(
      summary(detectFileType(buildOfficeShell("xl/workbook.xml"), "a.csv")),
    ).toBe("office:xlsx");
  });

  it("exposes the archive's entries", () => {
    const detection = detectFileType(fixture("sales.xlsx"), "sales.xlsx");
    expect(
      detection.ok && detection.kind === "office"
        ? detection.zip.find("xl/worksheets/sheet1.xml")?.name
        : null,
    ).toBe("xl/worksheets/sheet1.xml");
  });

  it.each([
    [
      "a ZIP that is not Office",
      buildZip([{ name: "photo.jpg", data: "x" }]),
      "unsupported_type",
    ],
    [
      "an OOXML package of another kind",
      buildOfficeShell("visio/document.xml"),
      "unsupported_type",
    ],
    [
      "a main part without content types",
      buildZip([{ name: "word/document.xml", data: "<x/>" }]),
      "unsupported_type",
    ],
    [
      "a package claiming two formats",
      buildZip([
        { name: "[Content_Types].xml", data: "<x/>" },
        { name: "word/document.xml", data: "<x/>" },
        { name: "ppt/presentation.xml", data: "<x/>" },
      ]),
      "invalid_file",
    ],
    ["a broken ZIP", bytes([0x50, 0x4b, 0x03, 0x04], "junk"), "invalid_file"],
  ])("refuses %s", (_label, input, code) => {
    expect(summary(detectFileType(input, "file.docx"))).toBe(code);
  });

  it("refuses a password-protected Office file as encrypted", () => {
    expect(
      summary(
        detectFileType(fixture("password-protected.docx"), "secret.docx"),
      ),
    ).toBe("encrypted_file");
    expect(
      summary(detectFileType(compoundFile("EncryptedPackage"), "a.xlsx")),
    ).toBe("encrypted_file");
  });

  it("refuses legacy Office files as unsupported", () => {
    expect(summary(detectFileType(fixture("legacy.doc"), "legacy.doc"))).toBe(
      "unsupported_type",
    );
    expect(summary(detectFileType(fixture("legacy.doc"), "legacy.docx"))).toBe(
      "unsupported_type",
    );
    expect(
      summary(detectFileType(compoundFile("WordDocument"), "a.docx")),
    ).toBe("unsupported_type");
  });

  it("takes text formats from the name when the content is text", () => {
    const csv = detectFileType(fixture("sales.csv"), "Sales.CSV");
    expect(summary(csv)).toBe("text:csv");
    expect(csv.ok && csv.kind === "text" ? csv.text : "").toContain(
      "Region,Q1",
    );
    expect(summary(detectFileType(bytes("a\tb\n"), "x.tsv"))).toBe("text:tsv");
    expect(summary(detectFileType(bytes("# Hi\n"), "x.markdown"))).toBe(
      "text:md",
    );
    expect(summary(detectFileType(bytes("plain"), "x.txt"))).toBe("text:txt");
    expect(summary(detectFileType(bytes("{}"), "x.json"))).toBe("text:json");
    expect(summary(detectFileType(bytes("<p>"), "x.htm"))).toBe("text:html");
    expect(summary(detectFileType(bytes("<a/>"), "x.xml"))).toBe("text:xml");
    expect(summary(detectFileType(bytes("a: 1"), "x.yml"))).toBe("text:yaml");
    // Code and logs are plain text.
    expect(summary(detectFileType(bytes("x = 1"), "x.py"))).toBe("text:txt");
  });

  it("reads UTF-16 and Windows-1252 text", () => {
    const utf16 = new Uint8Array([
      0xff,
      0xfe,
      ...Buffer.from("Größe,€\n", "utf16le"),
    ]);
    const detected = detectFileType(utf16, "data.csv");
    expect(detected.ok && detected.kind === "text" ? detected.text : "").toBe(
      "Größe,€\n",
    );
    const cp1252 = bytes("Gr", [0xf6, 0xdf], "e,", [0x80], "\n");
    const legacy = detectFileType(cp1252, "data.csv");
    expect(legacy.ok && legacy.kind === "text" ? legacy.text : "").toBe(
      "Größe,€\n",
    );
  });

  it.each([
    [
      "a binary named .csv",
      bytes([0x7f, 0x45, 0x4c, 0x46, 2, 1, 1, 0]),
      "a.csv",
    ],
    ["text with no known extension", bytes("hello"), "notes"],
    ["text named like an image", bytes("hello"), "cat.png"],
    ["SVG", bytes('<svg xmlns="http://www.w3.org/2000/svg"><script>'), "x.svg"],
    ["HTML named like an image", bytes("<!doctype html><script>"), "x.png"],
    ["a video named .ts", bytes([0x47, 0x40, 0, 0x10, 0, 0]), "x.ts"],
    ["RIFF that is not WebP", bytes("RIFF\0\0\0\0WAVEfmt "), "x.webp"],
    ["truncated PNG signature", bytes([0x89, 0x50, 0x4e, 0x47]), "x.png"],
    ["image signature not at offset 0", bytes(" ", [0xff, 0xd8, 0xff]), "x"],
    ["PDF header not at offset 0", bytes("<html>%PDF-1.7"), "x.pdf"],
    ["TIFF", bytes([0x49, 0x49, 0x2a, 0x00]), "x.tiff"],
  ])("refuses %s", (_label, input, name) => {
    expect(summary(detectFileType(input, name))).toBe("unsupported_type");
  });

  it("calls an empty upload or whitespace-only text empty", () => {
    expect(summary(detectFileType(bytes(), "x.csv"))).toBe("empty_file");
    expect(summary(detectFileType(bytes("\n \n"), "x.txt"))).toBe("empty_file");
  });
});

describe("isEncryptedOfficeFile", () => {
  it("needs the exact stream name, length and type", () => {
    expect(isEncryptedOfficeFile(compoundFile("EncryptedPackage"))).toBe(true);
    expect(isEncryptedOfficeFile(compoundFile("EncryptedPackage2"))).toBe(
      false,
    );
    expect(isEncryptedOfficeFile(compoundFile("EncryptionInfo"))).toBe(false);
    // The name inside ordinary content, not in a directory slot.
    const text = Buffer.alloc(1024);
    Buffer.from(compoundFile("x")).copy(text, 0, 0, 512);
    Buffer.from("EncryptedPackage", "utf16le").copy(text, 700);
    expect(isEncryptedOfficeFile(new Uint8Array(text))).toBe(false);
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
