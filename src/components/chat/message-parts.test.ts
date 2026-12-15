import { describe, expect, it } from "vitest";
import { filePartsView as viewOf } from "./message-parts";

const LABELS = { imageAlt: "Attached image", documentName: "Document" };

function filePartsView(
  files: Parameters<typeof viewOf>[0],
  source?: (id: string) => string,
) {
  return viewOf(files, { ...LABELS, source });
}

const SHARE = "aaaaaaaa-1111-4111-8111-11111111111b";
const ID = "22222222-2222-4222-8222-222222222222";

describe("filePartsView", () => {
  it("shows the owner's images and links the owner's documents", () => {
    const view = filePartsView([
      { mediaType: "image/webp", url: `/api/attachments/${ID}` },
      {
        mediaType: "application/pdf",
        url: `/api/attachments/${ID}`,
        filename: "Report.pdf",
      },
    ]);
    expect(view.images).toMatchObject([
      {
        src: `/api/attachments/${ID}?variant=thumbnail`,
        previewSrc: `/api/attachments/${ID}`,
      },
    ]);
    expect(view.documents).toMatchObject([
      {
        name: "Report.pdf",
        href: `/api/attachments/${ID}`,
        download: "Report.pdf",
      },
    ]);
  });

  it("shows a shared chat's images from the share's route", () => {
    const url = `/api/share/${SHARE}/attachments/${ID}`;
    const view = filePartsView([{ mediaType: "image/webp", url }]);
    expect(view.images).toMatchObject([
      { src: `${url}?variant=thumbnail`, previewSrc: url },
    ]);
  });

  it("shows a shared chat's documents as chips that are not links", () => {
    const view = filePartsView([
      { mediaType: "application/pdf", url: "", filename: "Plan.pdf" },
      { mediaType: "text/csv", url: "", filename: "Plan.pdf" },
      { mediaType: "image/png", url: "", filename: "photo.png" },
    ]);
    expect(view.images).toEqual([]);
    expect(view.documents.map((file) => file.href)).toEqual([
      undefined,
      undefined,
      undefined,
    ]);
    // Same name and URL twice still renders twice.
    expect(new Set(view.documents.map((file) => file.key)).size).toBe(3);
  });

  it("drops every other URL, loosely similar ones included", () => {
    for (const url of [
      "https://evil.example/x.png",
      `/api/share/${SHARE}/attachments/${ID}?variant=thumbnail`,
      `/api/share/${SHARE.toUpperCase()}/attachments/${ID}`,
      `/api/share/${SHARE}/attachments/${ID}/../../x`,
      `//api/share/${SHARE}/attachments/${ID}`,
      `/api/share/not-a-uuid/attachments/${ID}`,
      "javascript:alert(1)",
    ]) {
      const view = filePartsView([
        { mediaType: "image/webp", url },
        { mediaType: "application/pdf", url },
      ]);
      expect(view, url).toEqual({ images: [], documents: [] });
    }
  });

  it("loads stored attachments from a view's own route (an admin's)", () => {
    const route = (id: string) => `/api/admin/x/attachments/${id}`;
    const view = filePartsView(
      [
        { mediaType: "image/webp", url: `/api/attachments/${ID}` },
        {
          mediaType: "application/pdf",
          url: `/api/attachments/${ID}`,
          filename: "Report.pdf",
        },
        { mediaType: "application/pdf", url: "", filename: "Plan.pdf" },
      ],
      route,
    );
    expect(view.images).toMatchObject([
      { src: `${route(ID)}?variant=thumbnail`, previewSrc: route(ID) },
    ]);
    expect(view.documents.map((file) => file.href)).toEqual([
      route(ID),
      undefined,
    ]);
  });
});
