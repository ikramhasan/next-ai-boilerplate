import { describe, expect, it } from "vitest";
import { sanitizeFilename } from "@/lib/attachments/filename";
import { MAX_FILENAME_LENGTH } from "@/lib/attachments/limits";

describe("sanitizeFilename", () => {
  it("keeps an ordinary name and forces the real extension", () => {
    expect(sanitizeFilename("Quarterly report.pdf", "pdf")).toBe(
      "Quarterly report.pdf",
    );
    expect(sanitizeFilename("IMG_1234.JPG", "webp")).toBe("IMG_1234.webp");
    expect(sanitizeFilename("photo.heic", "webp")).toBe("photo.webp");
  });

  it("replaces a lying extension instead of trusting it", () => {
    expect(sanitizeFilename("invoice.html", "pdf")).toBe("invoice.pdf");
    expect(sanitizeFilename("cat.svg", "webp")).toBe("cat.webp");
    expect(sanitizeFilename("notes.v2", "pdf")).toBe("notes.v2.pdf");
  });

  it("ends a document in the upload's real extension", () => {
    expect(sanitizeFilename("deck.pptx", "pptx")).toBe("deck.pptx");
    expect(sanitizeFilename("report.docx", "pptx")).toBe("report.pptx");
    expect(sanitizeFilename("Budget.XLSX", "xlsx")).toBe("Budget.xlsx");
    expect(sanitizeFilename("old.doc", "docx")).toBe("old.docx");
    expect(sanitizeFilename("data.csv", "csv")).toBe("data.csv");
    expect(sanitizeFilename("export.txt", "csv")).toBe("export.csv");
    expect(sanitizeFilename("README.markdown", "md")).toBe("README.md");
    expect(sanitizeFilename("table.xlsx.csv", "csv")).toBe("table.xlsx.csv");
    expect(sanitizeFilename("data.json", "json")).toBe("data.json");
    expect(sanitizeFilename("page.htm", "html")).toBe("page.html");
    expect(sanitizeFilename("ci.yml", "yaml")).toBe("ci.yaml");
    // Code is stored as plain text and keeps saying what it was.
    expect(sanitizeFilename("main.py", "txt")).toBe("main.py.txt");
  });

  it("keeps only the last path segment", () => {
    expect(sanitizeFilename("../../etc/passwd", "pdf")).toBe("passwd.pdf");
    expect(sanitizeFilename("C:\\Users\\me\\scan.pdf", "pdf")).toBe("scan.pdf");
    expect(sanitizeFilename("a/b/", "pdf")).toBe("attachment.pdf");
    expect(sanitizeFilename("..", "pdf")).toBe("attachment.pdf");
  });

  it("removes control, bidi and zero-width characters", () => {
    // U+202E RIGHT-TO-LEFT OVERRIDE disguising "exe.pdf" as "fdp.exe".
    expect(sanitizeFilename("invoice\u202Efdp.exe", "pdf")).toBe(
      "invoicefdp.exe.pdf",
    );
    expect(sanitizeFilename("a\u0000b\u0007c\nd\u200Be.png", "webp")).toBe(
      "abcde.webp",
    );
    expect(sanitizeFilename("line\u2028break.pdf", "pdf")).toBe(
      "linebreak.pdf",
    );
  });

  it("replaces reserved characters and trims dots and spaces", () => {
    expect(sanitizeFilename('a<b>c:"d"|e?f*.pdf', "pdf")).toBe(
      "a_b_c__d__e_f_.pdf",
    );
    expect(sanitizeFilename("  ..hidden.pdf.. ", "pdf")).toBe("hidden.pdf");
    expect(sanitizeFilename("many   \t spaces.pdf", "pdf")).toBe(
      "many spaces.pdf",
    );
  });

  it("normalises Unicode and keeps non-Latin names", () => {
    expect(sanitizeFilename("cafe\u0301.pdf", "pdf")).toBe("caf\u00e9.pdf");
    expect(sanitizeFilename("報告書.pdf", "pdf")).toBe("報告書.pdf");
    expect(sanitizeFilename("📄 notes.pdf", "pdf")).toBe("📄 notes.pdf");
  });

  it("falls back to a default name when nothing is left", () => {
    expect(sanitizeFilename("", "webp")).toBe("attachment.webp");
    expect(sanitizeFilename("\u202E\u200B", "pdf")).toBe("attachment.pdf");
    // A dotfile loses its leading dot rather than its whole name.
    expect(sanitizeFilename(".pdf", "pdf")).toBe("pdf.pdf");
  });

  it("caps the length without splitting a character", () => {
    const name = sanitizeFilename(`${"😀".repeat(500)}.pdf`, "pdf");
    expect(Array.from(name)).toHaveLength(MAX_FILENAME_LENGTH);
    expect(name.endsWith("😀.pdf")).toBe(true);
    expect(name.isWellFormed()).toBe(true);
  });
});
