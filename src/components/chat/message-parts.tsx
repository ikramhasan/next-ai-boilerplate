"use client";

import { useTranslations } from "next-intl";
import { createContext, type ReactNode, use } from "react";
import {
  MessageAttachmentFile,
  MessageAttachmentFiles,
  MessageAttachmentGallery,
  type MessageAttachmentImageData,
  MessageAttachments,
} from "@/components/ui/message-attachment";
import { attachmentIdFromUrl } from "@/lib/attachments/url";

/*
 * Pieces of a message: how long reasoning took, and attachments.
 */

// --- Reasoning ----------------------------------------------------------------

/**
 * How long each reasoning part took, measured in this tab while it
 * streamed, until the server's recorded duration arrives with the turn's
 * end (`metadata.reasoningMs`, also what a reload shows). Lives with the
 * chat session, so it survives navigations.
 */
export interface ReasoningTimes {
  times: Map<string, { start: number; end?: number }>;
  /**
   * Whether streaming reasoning is being watched live (a turn this tab
   * sent). A resumed stream replays in a burst; timing it would be wrong.
   */
  measuring: () => boolean;
}

const ReasoningTimesContext = createContext<ReasoningTimes | null>(null);

export function ReasoningTimesProvider({
  times,
  children,
}: {
  times: ReasoningTimes;
  children: ReactNode;
}) {
  return (
    <ReasoningTimesContext value={times}>{children}</ReasoningTimesContext>
  );
}

/** The tab's reasoning timings (null outside a chat, as in some stories). */
export function useReasoningTimes(): ReasoningTimes | null {
  return use(ReasoningTimesContext);
}

// --- Attachments -------------------------------------------------------------

export interface FilePartData {
  mediaType: string;
  url: string;
  filename?: string;
}

/**
 * Sizes this tab knows for attachments it uploaded, so their tiles reserve
 * the right shape before the image loads.
 */
export const attachmentDimensions = new Map<
  string,
  { width?: number; height?: number; size: number }
>();

function isSafeAttachmentUrl(url: string): boolean {
  // Only our own attachment route, a local preview or an inline image (the
  // storyboard's fixtures) ever becomes a src.
  return (
    attachmentIdFromUrl(url) !== null ||
    url.startsWith("blob:") ||
    url.startsWith("data:image/")
  );
}

function thumbnailOf(url: string): string {
  return attachmentIdFromUrl(url) ? `${url}?variant=thumbnail` : url;
}

export function FileParts({ files }: { files: readonly FilePartData[] }) {
  const t = useTranslations("chat.message");
  const safe = files.filter((file) => isSafeAttachmentUrl(file.url));
  if (safe.length === 0) {
    return null;
  }
  const images: MessageAttachmentImageData[] = safe
    .filter((file) => file.mediaType.startsWith("image/"))
    .map((file) => {
      const known = attachmentDimensions.get(file.url);
      return {
        src: thumbnailOf(file.url),
        previewSrc: file.url,
        alt: file.filename ?? t("attachedImage"),
        width: known?.width,
        height: known?.height,
      };
    });
  const documents = safe.filter((file) => !file.mediaType.startsWith("image/"));
  return (
    <MessageAttachments>
      {images.length > 0 ? <MessageAttachmentGallery images={images} /> : null}
      {documents.length > 0 ? (
        <MessageAttachmentFiles>
          {documents.map((file) => (
            <MessageAttachmentFile
              key={file.url}
              name={file.filename ?? t("document")}
              type={file.mediaType}
              size={attachmentDimensions.get(file.url)?.size}
              href={attachmentIdFromUrl(file.url) ? file.url : undefined}
              download={file.filename ?? true}
            />
          ))}
        </MessageAttachmentFiles>
      ) : null}
    </MessageAttachments>
  );
}
