"use client";

import { createContext, type ReactNode, use, useEffect, useState } from "react";
import {
  MessageAttachmentFile,
  MessageAttachmentFiles,
  MessageAttachmentGallery,
  type MessageAttachmentImageData,
  MessageAttachments,
} from "@/components/ui/message-attachment";
import {
  Reasoning,
  ReasoningContent,
  ReasoningText,
  ReasoningTrigger,
} from "@/components/ui/reasoning";
import { attachmentIdFromUrl } from "@/lib/attachments/url";
import { formatThinkingDuration } from "./thinking-duration";

/*
 * Pieces of a message: reasoning with how long it took, and attachments.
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

function useReasoningDuration(key: string, streaming: boolean) {
  const context = use(ReasoningTimesContext);
  const times = context?.times;
  const [duration, setDuration] = useState<string | undefined>(() => {
    const entry = times?.get(key);
    return entry?.end
      ? formatThinkingDuration(entry.end - entry.start)
      : undefined;
  });

  useEffect(() => {
    if (!times) {
      return;
    }
    const entry = times.get(key);
    if (streaming) {
      if (!entry && context?.measuring()) {
        times.set(key, { start: Date.now() });
      }
      return;
    }
    if (entry && !entry.end) {
      entry.end = Date.now();
      setDuration(formatThinkingDuration(entry.end - entry.start));
    }
  }, [times, context, key, streaming]);

  return duration;
}

export function ReasoningPart({
  partKey,
  recordedMs,
  text,
  streaming,
  stopped,
}: {
  partKey: string;
  /** The server's measurement, once the turn has ended. */
  recordedMs?: number;
  text: string;
  streaming: boolean;
  stopped: boolean;
}) {
  const measured = useReasoningDuration(partKey, streaming);
  const duration =
    recordedMs === undefined ? measured : formatThinkingDuration(recordedMs);
  let status: "streaming" | "stopped" | "complete" = "complete";
  if (streaming) {
    status = "streaming";
  } else if (stopped) {
    status = "stopped";
  }
  return (
    <Reasoning status={status} duration={duration}>
      <ReasoningTrigger />
      <ReasoningContent>
        <ReasoningText>{text}</ReasoningText>
      </ReasoningContent>
    </Reasoning>
  );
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
        alt: file.filename ?? "Attached image",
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
              name={file.filename ?? "Document"}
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
