import { describe, expect, it } from "vitest";
import {
  attachmentIdFromUrl,
  attachmentUrl,
  isAttachmentId,
  sharedAttachmentFromUrl,
  sharedAttachmentThumbnailUrl,
  sharedAttachmentUrl,
} from "@/lib/attachments/url";

const ID = "01937d3a-8f5e-7c41-9b2a-3e4f5a6b7c8d";

describe("attachmentIdFromUrl", () => {
  it("parses our own URL and round-trips attachmentUrl", () => {
    expect(attachmentIdFromUrl(`/api/attachments/${ID}`)).toBe(ID);
    expect(attachmentIdFromUrl(attachmentUrl(ID))).toBe(ID);
  });

  it.each([
    `https://evil.example/api/attachments/${ID}`,
    `http://localhost:3000/api/attachments/${ID}`,
    `//evil.example/api/attachments/${ID}`,
    `/api/attachments/${ID}/`,
    `/api/attachments/${ID}?variant=thumbnail`,
    `/api/attachments/${ID}#x`,
    `/api/attachments/${ID}\n`,
    `/api/attachments/${ID.toUpperCase()}`,
    `/api/attachments/../attachments/${ID}`,
    `/api/attachments/%2e%2e/${ID}`,
    `/api/avatar/${ID}`,
    `api/attachments/${ID}`,
    "/api/attachments/not-a-uuid",
    "/api/attachments/",
    `/api/attachments/${ID.slice(0, -1)}`,
    `data:image/png;base64,${ID}`,
    "",
  ])("returns null for %j", (url) => {
    expect(attachmentIdFromUrl(url)).toBeNull();
  });
});

describe("isAttachmentId", () => {
  it("accepts only lowercase UUIDs", () => {
    expect(isAttachmentId(ID)).toBe(true);
    expect(isAttachmentId(ID.toUpperCase())).toBe(false);
    expect(isAttachmentId(`${ID} `)).toBe(false);
    expect(isAttachmentId("1; drop table attachment")).toBe(false);
  });
});

describe("shared attachment URLs", () => {
  const SHARE = "5b0e8f6a-3c2d-4e1f-9a8b-7c6d5e4f3a2b";

  it("builds the share-scoped forms and parses them back", () => {
    expect(sharedAttachmentUrl(SHARE, ID)).toBe(
      `/api/share/${SHARE}/attachments/${ID}`,
    );
    expect(sharedAttachmentThumbnailUrl(SHARE, ID)).toBe(
      `/api/share/${SHARE}/attachments/${ID}?variant=thumbnail`,
    );
    expect(sharedAttachmentFromUrl(sharedAttachmentUrl(SHARE, ID))).toEqual({
      shareId: SHARE,
      attachmentId: ID,
    });
  });

  it("is not mistaken for the owner's form, nor the owner's for it", () => {
    expect(attachmentIdFromUrl(sharedAttachmentUrl(SHARE, ID))).toBeNull();
    expect(sharedAttachmentFromUrl(attachmentUrl(ID))).toBeNull();
  });

  it.each([
    `https://evil.example/api/share/${SHARE}/attachments/${ID}`,
    `//evil.example/api/share/${SHARE}/attachments/${ID}`,
    `/api/share/${SHARE}/attachments/${ID}/`,
    `/api/share/${SHARE}/attachments/${ID}?variant=thumbnail`,
    `/api/share/${SHARE}/attachments/${ID}#x`,
    `/api/share/${SHARE}/attachments/${ID}\n`,
    `/api/share/${SHARE.toUpperCase()}/attachments/${ID}`,
    `/api/share/${SHARE}/attachments/${ID.toUpperCase()}`,
    `/api/share/${SHARE}/attachments/../${ID}`,
    `/api/share/%2e%2e/attachments/${ID}`,
    `/api/share/not-a-uuid/attachments/${ID}`,
    `/api/share/${SHARE}/attachments/`,
    `/api/share/${SHARE}/${ID}`,
    `api/share/${SHARE}/attachments/${ID}`,
    "",
  ])("returns null for %j", (url) => {
    expect(sharedAttachmentFromUrl(url)).toBeNull();
  });
});
