import { createTranslator } from "next-intl";
import { describe, expect, it } from "vitest";
import { MESSAGES } from "@/i18n/messages";
import { DOCUMENT_TYPES, UPLOAD_ACCEPT } from "@/lib/attachments/file-types";
import { MAX_PDF_PAGES, MAX_UPLOAD_BYTES } from "@/lib/attachments/limits";
import {
  rejectReason as rejectProblem,
  TOO_MANY_FILES,
  type UploadProblem,
  uploadErrorMessage as uploadProblem,
  uploadProblemText,
} from "./uploads";

const t = createTranslator({
  locale: "en",
  messages: MESSAGES.en,
  namespace: "chat.uploadErrors",
});
const say = (problem: UploadProblem | null) =>
  problem && uploadProblemText(t, problem);
// The English sentences the composer shows.
const rejectReason = (file: { name: string; type: string; size: number }) =>
  say(rejectProblem(file));
const uploadErrorMessage = (status: number, body: string) =>
  say(uploadProblem(status, body));

const file = (name: string, type: string, size = 1000) => ({
  name,
  type,
  size,
});

describe("rejectReason", () => {
  it("accepts images and PDFs by type", () => {
    expect(rejectReason(file("photo.jpg", "image/jpeg"))).toBeNull();
    expect(rejectReason(file("image.png", "image/png"))).toBeNull();
    expect(rejectReason(file("scan", "application/pdf"))).toBeNull();
  });

  it("accepts every document format by extension, whatever the browser says", () => {
    for (const format of Object.values(DOCUMENT_TYPES)) {
      for (const extension of format.extensions) {
        expect(rejectReason(file(`file.${extension}`, ""))).toBeNull();
        expect(
          rejectReason(file(`FILE.${extension.toUpperCase()}`, "")),
        ).toBeNull();
        expect(
          rejectReason(file(`file.${extension}`, "application/octet-stream")),
        ).toBeNull();
        expect(
          rejectReason(file(`file.${extension}`, format.mediaType)),
        ).toBeNull();
      }
    }
  });

  it("accepts logs, settings and code by extension", () => {
    // Browsers take TypeScript for a video.
    expect(rejectReason(file("main.ts", "video/mp2t"))).toBeNull();
    expect(rejectReason(file("main.py", ""))).toBeNull();
    expect(rejectReason(file("server.log", ""))).toBeNull();
    expect(UPLOAD_ACCEPT.split(",")).toContain(".py");
  });

  it("refuses other types with the list of what is taken", () => {
    const reason =
      "Only images, PDFs, Word, PowerPoint, Excel, CSV and text files.";
    expect(rejectReason(file("archive.zip", "application/zip"))).toBe(reason);
    expect(rejectReason(file("clip.mp4", "video/mp4"))).toBe(reason);
    expect(rejectReason(file("image.svg", "image/svg+xml"))).toBe(reason);
    // A document type is not enough without its extension.
    expect(rejectReason(file("notes", "text/plain"))).toBe(reason);
  });

  it("says what to do with old Office files", () => {
    expect(rejectReason(file("letter.doc", "application/msword"))).toBe(
      "Old .doc files can't be read. Save it as .docx first.",
    );
    expect(rejectReason(file("Budget.XLS", ""))).toBe(
      "Old .xls files can't be read. Save it as .xlsx first.",
    );
    expect(rejectReason(file("deck.ppt", ""))).toBe(
      "Old .ppt files can't be read. Save it as .pptx first.",
    );
  });

  it("refuses empty and oversized files", () => {
    expect(rejectReason(file("notes.md", "", 0))).toBe("The file is empty.");
    expect(rejectReason(file("deck.pptx", "", MAX_UPLOAD_BYTES + 1))).toBe(
      "Larger than 20 MB.",
    );
    expect(rejectReason(file("deck.pptx", "", MAX_UPLOAD_BYTES))).toBeNull();
  });

  it("matches the file input's accept list", () => {
    for (const token of [".docx", ".pptx", ".xlsx", ".csv", ".md", ".txt"]) {
      expect(UPLOAD_ACCEPT.split(",")).toContain(token);
    }
  });
});

describe("too many files", () => {
  it("says the cap", () => {
    expect(say(TOO_MANY_FILES)).toBe("Up to 10 files per message.");
  });
});

describe("uploadErrorMessage", () => {
  const body = (error: string) => JSON.stringify({ error });

  it("has a sentence for every conversion error", () => {
    expect(uploadErrorMessage(400, body("encrypted_file"))).toBe(
      "Password-protected files can't be read.",
    );
    expect(uploadErrorMessage(413, body("too_many_pages"))).toBe(
      `More than ${MAX_PDF_PAGES} pages.`,
    );
    expect(uploadErrorMessage(422, body("conversion_failed"))).toBe(
      "The file couldn't be opened. Try saving it as a PDF.",
    );
    expect(uploadErrorMessage(422, body("conversion_timeout"))).toBe(
      "The file took too long to open. Try saving it as a PDF.",
    );
    expect(uploadErrorMessage(503, body("converter_busy"))).toBe(
      "Too many files are being opened. Try again in a moment.",
    );
    expect(uploadErrorMessage(503, body("converter_unavailable"))).toBe(
      "Files can't be opened right now. Try again in a moment.",
    );
  });

  it("names what can be attached when the server refuses the type", () => {
    expect(uploadErrorMessage(415, body("unsupported_type"))).toBe(
      "Only images, PDFs, Word, PowerPoint, Excel, CSV and text files.",
    );
  });

  it("falls back for unknown codes and bodies", () => {
    expect(uploadErrorMessage(400, body("something_new"))).toBe(
      "The upload failed.",
    );
    expect(uploadErrorMessage(502, "<html>Bad gateway</html>")).toBe(
      "The upload failed. Try again.",
    );
  });
});
