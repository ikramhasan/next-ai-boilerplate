import {
  FileArchiveIcon,
  FileCodeIcon,
  FileSpreadsheetIcon,
  FileTextIcon,
  PresentationIcon,
} from "lucide-react";
import { describe, expect, it } from "vitest";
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
};

const TONES: Record<DocumentFormat, string> = {
  docx: "primary",
  pptx: "warning",
  xlsx: "success",
  csv: "success",
  tsv: "success",
  txt: "primary",
  md: "primary",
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
    expect(fileKindOf("application/json", "schema.json").icon).toBe(
      FileCodeIcon,
    );
    expect(fileKindOf("text/html", "page.html").label).toBe("Code");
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
});
