"use client";

import { useTranslations } from "next-intl";
import { type RefObject, useEffect, useRef, useState } from "react";
import { MAX_CONCURRENT_UPLOADS } from "@/lib/attachments/limits";
import {
  deleteUpload,
  MAX_FILES,
  rejectReason,
  TOO_MANY_FILES,
  UploadError,
  type UploadedAttachment,
  uploadAttachment,
  uploadProblemText,
} from "@/lib/chat-ui/uploads";
import { attachmentDimensions } from "./message-parts";

/*
 * The composer's attachments: each file uploads as soon as it is added,
 * with progress, a reason when it fails (checked here first, then the
 * server's), retry, and removal that deletes the upload. Once the bytes are
 * sent the server may still be working (converting a Word file can take
 * seconds): a card that waits longer than `PROCESSING_DELAY_MS` for the
 * answer turns `processing`, so quick uploads never flash that state.
 *
 * At most `MAX_CONCURRENT_UPLOADS` are in flight at once and the rest wait
 * their turn: the server refuses more than that per user, and ten files
 * picked together would otherwise lose some to "Too many uploads at once".
 */

const PROCESSING_DELAY_MS = 500;

export interface DraftAttachment {
  localId: string;
  name: string;
  size: number;
  mediaType: string;
  /** A local preview of an image (object URL). */
  previewUrl: string | null;
  /** `processing`: sent, the server is still converting or reading it. */
  state: "uploading" | "processing" | "done" | "error";
  /** 0–1 while uploading. */
  progress: number;
  /** Why it failed, in the viewer's language. */
  error?: string;
  /** Rejected before upload (type, size, count): retrying can't help. */
  rejected?: boolean;
  uploaded?: UploadedAttachment;
}

interface Pending {
  file: File;
  controller: AbortController;
}

/**
 * `alive` is an element of the composer's screen: its uploads are stopped
 * when the screen unmounts, not while the chat area keeps it hidden.
 */
export function useDraftAttachments(alive: RefObject<HTMLElement | null>) {
  const t = useTranslations("chat");
  const tErrors = useTranslations("chat.uploadErrors");
  const [items, setItems] = useState<DraftAttachment[]>([]);
  const pending = useRef(new Map<string, Pending>());
  // Uploads waiting for a free slot, oldest first, and how many are in flight.
  const waiting = useRef<string[]>([]);
  const inFlight = useRef(0);

  useEffect(() => {
    const uploads = pending.current;
    // Hidden (`<Activity>`), the screen's elements stay in the document and
    // its uploads go on; unmounted, they leave it. Checked once the commit
    // that hid or removed it is done.
    const element = alive.current;
    return () => {
      setTimeout(() => {
        if (element?.isConnected) {
          return;
        }
        for (const upload of uploads.values()) {
          upload.controller.abort();
        }
      }, 0);
    };
  }, [alive]);

  function update(localId: string, patch: Partial<DraftAttachment>) {
    setItems((current) =>
      current.map((item) =>
        item.localId === localId ? { ...item, ...patch } : item,
      ),
    );
  }

  function start(localId: string, file: File) {
    const controller = new AbortController();
    pending.current.set(localId, { file, controller });
    update(localId, { state: "uploading", progress: 0, error: undefined });
    waiting.current.push(localId);
    sendNext();
  }

  /** Send waiting uploads while there is a free slot. */
  function sendNext() {
    while (inFlight.current < MAX_CONCURRENT_UPLOADS) {
      const localId = waiting.current.shift();
      if (localId === undefined) {
        return;
      }
      const upload = pending.current.get(localId);
      // Removed, or the composer went away, while it waited.
      if (upload && !upload.controller.signal.aborted) {
        inFlight.current++;
        send(localId, upload);
      }
    }
  }

  function send(localId: string, { file, controller }: Pending) {
    let timer: ReturnType<typeof setTimeout> | undefined;
    controller.signal.addEventListener("abort", () => clearTimeout(timer), {
      once: true,
    });
    uploadAttachment(file, {
      signal: controller.signal,
      onProgress: (progress) => update(localId, { progress }),
      onSent: () => {
        timer = setTimeout(
          () => update(localId, { state: "processing", progress: 1 }),
          PROCESSING_DELAY_MS,
        );
      },
    })
      .then((uploaded) => {
        clearTimeout(timer);
        attachmentDimensions.set(uploaded.url, {
          width: uploaded.width ?? undefined,
          height: uploaded.height ?? undefined,
          // The picked file's size, which the download gives back; the
          // server's `size` is what the model reads (a converted PDF).
          size: file.size,
        });
        update(localId, { state: "done", progress: 1, uploaded });
      })
      .catch((error: unknown) => {
        clearTimeout(timer);
        if (controller.signal.aborted) {
          return;
        }
        update(localId, {
          state: "error",
          error: uploadProblemText(
            tErrors,
            error instanceof UploadError
              ? error.problem
              : { key: "failedTryAgain" },
          ),
        });
      })
      .finally(() => {
        inFlight.current--;
        sendNext();
      });
  }

  function add(files: readonly File[]) {
    const room = Math.max(0, MAX_FILES - items.length);
    const added: DraftAttachment[] = files.map((file, index) => {
      const problem = index >= room ? TOO_MANY_FILES : rejectReason(file);
      const reason = problem ? uploadProblemText(tErrors, problem) : null;
      return {
        localId: crypto.randomUUID(),
        name: file.name || t("attachment.pastedFile"),
        size: file.size,
        mediaType: file.type,
        previewUrl:
          !reason && file.type.startsWith("image/")
            ? URL.createObjectURL(file)
            : null,
        state: reason ? "error" : "uploading",
        progress: 0,
        error: reason ?? undefined,
        rejected: reason !== null,
      };
    });
    setItems((current) => [...current, ...added]);
    added.forEach((item, index) => {
      const file = files[index];
      if (!item.rejected && file) {
        start(item.localId, file);
      }
    });
  }

  function remove(localId: string) {
    const item = items.find((entry) => entry.localId === localId);
    pending.current.get(localId)?.controller.abort();
    pending.current.delete(localId);
    if (item?.uploaded) {
      deleteUpload(item.uploaded.id);
    }
    if (item?.previewUrl) {
      URL.revokeObjectURL(item.previewUrl);
    }
    setItems((current) => current.filter((entry) => entry.localId !== localId));
  }

  function retry(localId: string) {
    const file = pending.current.get(localId)?.file;
    if (file) {
      start(localId, file);
    }
  }

  /** Hand the uploaded files to a message and empty the composer. */
  function take(): UploadedAttachment[] {
    const uploaded = items.flatMap((item) =>
      item.uploaded ? [item.uploaded] : [],
    );
    for (const item of items) {
      if (item.previewUrl) {
        URL.revokeObjectURL(item.previewUrl);
      }
    }
    pending.current.clear();
    setItems([]);
    return uploaded;
  }

  return {
    items,
    uploading: items.some(isInFlight),
    ready: items.filter((item) => item.state === "done").length,
    failed: items.some((item) => item.state === "error"),
    add,
    remove,
    retry,
    take,
  };
}

/** Still on its way: uploading, or sent and being converted or read. */
export function isInFlight(item: Pick<DraftAttachment, "state">) {
  return item.state === "uploading" || item.state === "processing";
}
