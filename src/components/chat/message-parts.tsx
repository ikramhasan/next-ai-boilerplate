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
import {
  attachmentIdFromUrl,
  sharedAttachmentFromUrl,
  sharedAttachmentThumbnailUrl,
} from "@/lib/attachments/url";

/*
 * Pieces of a message: how long reasoning took, and attachments (and where
 * a viewer who is not the owner loads them from).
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

/**
 * Where to load a stored attachment from, by id. Without a provider: the
 * URL the file part carries (the owner's `/api/attachments/<id>`). A view
 * of someone else's chat supplies its own route; the stored URL is still
 * what decides that a part is one of our attachments.
 */
export type AttachmentSource = (attachmentId: string) => string;

export const AttachmentSourceContext = createContext<AttachmentSource | null>(
  null,
);

export function AttachmentSourceProvider({
  source,
  children,
}: {
  source: AttachmentSource;
  children: ReactNode;
}) {
  return (
    <AttachmentSourceContext value={source}>{children}</AttachmentSourceContext>
  );
}

/** An image's tile, or a document's chip (`href` only for a stored file). */
interface FilePartsView {
  images: {
    key: string;
    src: string;
    previewSrc: string;
    alt: string;
    /** The key of its known dimensions (`attachmentDimensions`). */
    dimensionsKey: string;
  }[];
  documents: {
    key: string;
    name: string;
    type: string;
    href: string | undefined;
    /** The `download` name for a link: the filename, else the browser's. */
    download: string | true;
    dimensionsKey: string | undefined;
  }[];
}

/**
 * Where a file part's URL points: one of our stored attachments (loaded
 * from `source` when a view supplies one), a shared chat's image route
 * (both parsed strictly), a local preview or inline image (the
 * storyboard's fixtures), a shared chat's document (no URL), or anywhere
 * else (null: never rendered).
 */
function sourceOf(url: string, source: AttachmentSource | null) {
  const own = attachmentIdFromUrl(url);
  if (own) {
    const stored = source ? source(own) : url;
    return {
      kind: "own",
      full: stored,
      thumbnail: `${stored}?variant=thumbnail`,
    } as const;
  }
  const shared = sharedAttachmentFromUrl(url);
  if (shared) {
    return {
      kind: "shared",
      full: url,
      thumbnail: sharedAttachmentThumbnailUrl(
        shared.shareId,
        shared.attachmentId,
      ),
    } as const;
  }
  if (url.startsWith("blob:") || url.startsWith("data:image/")) {
    return { kind: "local", full: url, thumbnail: url } as const;
  }
  return url === ""
    ? ({ kind: "none", full: null, thumbnail: null } as const)
    : null;
}

/**
 * Which files show and how. Only our own attachment routes (or the route
 * the view's `source` gives for them), a shared chat's image route, a local
 * preview or an inline image ever become a src. A shared chat's document
 * has no URL (`""`): it shows as a chip that is not a link, and only a
 * stored attachment is ever a download. Anything else is dropped.
 */
export function filePartsView(
  files: readonly FilePartData[],
  {
    source = null,
    imageAlt,
    documentName,
  }: {
    source?: AttachmentSource | null;
    /** An image without a filename. */
    imageAlt: string;
    /** A document without a filename. */
    documentName: string;
  },
): FilePartsView {
  const view: FilePartsView = { images: [], documents: [] };
  for (const [index, file] of files.entries()) {
    const where = sourceOf(file.url, source);
    if (!where) {
      continue;
    }
    const key = `${index}:${file.url}`;
    if (file.mediaType.startsWith("image/") && where.thumbnail) {
      view.images.push({
        key,
        src: where.thumbnail,
        previewSrc: where.full,
        alt: file.filename ?? imageAlt,
        dimensionsKey: file.url,
      });
    } else {
      view.documents.push(documentOf(file, key, where, documentName));
    }
  }
  return view;
}

/** A document's chip: a download link only for one of our stored files. */
function documentOf(
  file: FilePartData,
  key: string,
  where: NonNullable<ReturnType<typeof sourceOf>>,
  documentName: string,
): FilePartsView["documents"][number] {
  const stored = where.kind === "own";
  return {
    key,
    name: file.filename ?? documentName,
    type: file.mediaType,
    href: stored ? where.full : undefined,
    download: file.filename ?? true,
    dimensionsKey: stored ? file.url : undefined,
  };
}

export function FileParts({ files }: { files: readonly FilePartData[] }) {
  const t = useTranslations("chat.message");
  const source = use(AttachmentSourceContext);
  const { images, documents } = filePartsView(files, {
    source,
    imageAlt: t("attachedImage"),
    documentName: t("document"),
  });
  if (images.length === 0 && documents.length === 0) {
    return null;
  }
  const tiles: MessageAttachmentImageData[] = images.map((image) => {
    const known = attachmentDimensions.get(image.dimensionsKey);
    return {
      src: image.src,
      previewSrc: image.previewSrc,
      alt: image.alt,
      width: known?.width,
      height: known?.height,
    };
  });
  return (
    <MessageAttachments>
      {tiles.length > 0 ? <MessageAttachmentGallery images={tiles} /> : null}
      {documents.length > 0 ? (
        <MessageAttachmentFiles>
          {documents.map((file) => (
            <MessageAttachmentFile
              key={file.key}
              name={file.name}
              type={file.type}
              size={
                file.dimensionsKey
                  ? attachmentDimensions.get(file.dimensionsKey)?.size
                  : undefined
              }
              href={file.href}
              download={file.href ? file.download : undefined}
            />
          ))}
        </MessageAttachmentFiles>
      ) : null}
    </MessageAttachments>
  );
}
