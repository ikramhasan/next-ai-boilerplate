import {
  FileArchiveIcon,
  FileCodeIcon,
  FileSpreadsheetIcon,
  FileTextIcon,
  PresentationIcon,
} from "lucide-react";
import { createTranslator } from "next-intl";
import { describe, expect, it } from "vitest";
import { MESSAGES } from "@/i18n/messages";
import {
  DOCUMENT_TYPES,
  type DocumentFormat,
} from "@/lib/attachments/file-types";
import { fileKindOf } from "./message-attachment";

const ICONS: Record<DocumentFormat, unknown> = {
  docx: FileTextIcon,
  pptx: PresentationIcon,
  xlsx: FileSpreadsheetIcon,
  csv: FileSpreadsheetIcon,
  tsv: FileSpreadsheetIcon,
  txt: FileTextIcon,
  md: FileTextIcon,
  json: FileCodeIcon,
  html: FileCodeIcon,
  xml: FileCodeIcon,
  yaml: FileCodeIcon,
};

const TONES: Record<DocumentFormat, string> = {
  docx: "primary",
  pptx: "warning",
  xlsx: "success",
  csv: "success",
  tsv: "success",
  txt: "primary",
  md: "primary",
  json: "primary",
  html: "primary",
  xml: "primary",
  yaml: "primary",
};

describe("fileKindOf", () => {
  const formats = Object.keys(DOCUMENT_TYPES) as DocumentFormat[];

  it.each(formats)(
    "labels %s like the composer card, by type or by name",
    (format) => {
      const { mediaType, extensions, label } = DOCUMENT_TYPES[format];
      for (const extension of extensions) {
        const name = `Quarterly review.${extension}`;
        // As sent: the upload's media type and its real extension.
        for (const kind of [
          fileKindOf(mediaType, name),
          // A part with only one of the two still lands right.
          fileKindOf(undefined, name),
          fileKindOf("", name),
          fileKindOf("application/octet-stream", name),
          fileKindOf(mediaType, "Quarterly review"),
        ]) {
          expect(kind.label).toBe(label);
          expect(kind.icon).toBe(ICONS[format]);
          expect(kind.tone).toBe(TONES[format]);
        }
      }
    },
  );

  it("keeps PowerPoint and Word off the generic document and code kinds", () => {
    // Every OOXML type contains "officedocument" and "xml".
    expect(
      fileKindOf(
        "application/vnd.openxmlformats-officedocument.presentationml.presentation",
        "deck.pptx",
      ).label,
    ).toBe("PowerPoint");
    expect(
      fileKindOf(
        "application/vnd.openxmlformats-officedocument.wordprocessingml.document",
        "brief.docx",
      ).label,
    ).toBe("Word");
  });

  it("still sorts the formats we don't upload", () => {
    expect(fileKindOf("application/pdf", "report.pdf").label).toBe("PDF");
    expect(fileKindOf("application/zip", "assets.zip").icon).toBe(
      FileArchiveIcon,
    );
    expect(fileKindOf("text/css", "app.css").label).toBe("Code");
    expect(
      fileKindOf("application/vnd.oasis.opendocument.presentation", "a.odp")
        .label,
    ).toBe("Presentation");
    expect(
      fileKindOf("application/vnd.oasis.opendocument.spreadsheet", "a.ods")
        .label,
    ).toBe("Spreadsheet");
    expect(fileKindOf("application/rtf", "letter.rtf").label).toBe("Document");
    expect(fileKindOf("image/png", "chart.png").label).toBe("Image");
    expect(fileKindOf(undefined, "LICENSE")).toMatchObject({
      label: "File",
      tone: "default",
    });
    expect(fileKindOf(undefined, "build.gradle").label).toBe("GRADLE");
  });

  it("translates the word labels, and keeps the English as it was", () => {
    const en = createTranslator({
      locale: "en",
      messages: MESSAGES.en,
      namespace: "ui.messageAttachment.kinds",
    });
    const bn = createTranslator({
      locale: "bn",
      messages: MESSAGES.bn,
      namespace: "ui.messageAttachment.kinds",
    });
    const words: Array<[string | undefined, string]> = [
      ["image/png", "chart.png"],
      ["application/vnd.oasis.opendocument.presentation", "a.odp"],
      ["application/vnd.oasis.opendocument.spreadsheet", "a.ods"],
      ["application/zip", "assets.zip"],
      ["text/css", "app.css"],
      ["audio/mpeg", "talk.mp3"],
      ["video/mp4", "clip.mp4"],
      ["text/plain", "notes.txt"],
      ["application/rtf", "letter.rtf"],
      [undefined, "LICENSE"],
    ];
    for (const [type, name] of words) {
      const kind = fileKindOf(type, name);
      expect(kind.labelKey).toBeDefined();
      if (!kind.labelKey) continue;
      expect(en(kind.labelKey)).toBe(kind.label);
      expect(bn(kind.labelKey)).not.toBe(kind.label);
    }
    // Format names are not translated.
    expect(
      fileKindOf("application/pdf", "report.pdf").labelKey,
    ).toBeUndefined();
    expect(fileKindOf(undefined, "build.gradle").labelKey).toBeUndefined();
  });
});
