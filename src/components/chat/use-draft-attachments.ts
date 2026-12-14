"use client";

import { useEffect, useRef, useState } from "react";
import {
  deleteUpload,
  MAX_FILES,
  rejectReason,
  UploadError,
  type UploadedAttachment,
  uploadAttachment,
} from "@/lib/chat-ui/uploads";
import { attachmentDimensions } from "./message-parts";

/*
 * The composer's attachments: each file uploads as soon as it is added,
 * with progress, a reason when it fails (checked here first, then the
 * server's), retry, and removal that deletes the upload.
 */

export interface DraftAttachment {
  localId: string;
  name: string;
  size: number;
  mediaType: string;
  /** A local preview of an image (object URL). */
  previewUrl: string | null;
  state: "uploading" | "done" | "error";
  /** 0–1 while uploading. */
  progress: number;
  error?: string;
  /** Rejected before upload (type, size, count): retrying can't help. */
  rejected?: boolean;
  uploaded?: UploadedAttachment;
}

interface Pending {
  file: File;
  controller: AbortController;
}

export function useDraftAttachments() {
  const [items, setItems] = useState<DraftAttachment[]>([]);
  const pending = useRef(new Map<string, Pending>());

  useEffect(() => {
    const uploads = pending.current;
    return () => {
      for (const upload of uploads.values()) {
        upload.controller.abort();
      }
    };
  }, []);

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
    uploadAttachment(file, {
      signal: controller.signal,
      onProgress: (progress) => update(localId, { progress }),
    })
      .then((uploaded) => {
        attachmentDimensions.set(uploaded.url, {
          width: uploaded.width ?? undefined,
          height: uploaded.height ?? undefined,
          size: uploaded.size,
        });
        update(localId, { state: "done", progress: 1, uploaded });
      })
      .catch((error: unknown) => {
        if (controller.signal.aborted) {
          return;
        }
        update(localId, {
          state: "error",
          error:
            error instanceof UploadError
              ? error.message
              : "The upload failed. Try again.",
        });
      });
  }

  function add(files: readonly File[]) {
    const room = Math.max(0, MAX_FILES - items.length);
    const added: DraftAttachment[] = files.map((file, index) => {
      const reason =
        index >= room
          ? `Up to ${MAX_FILES} files per message.`
          : rejectReason(file);
      return {
        localId: crypto.randomUUID(),
        name: file.name || "Pasted file",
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
    uploading: items.some((item) => item.state === "uploading"),
    ready: items.filter((item) => item.state === "done").length,
    failed: items.some((item) => item.state === "error"),
    add,
    remove,
    retry,
    take,
  };
}
