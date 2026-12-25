"use client";

import { useTranslations } from "next-intl";
import {
  type RefObject,
  useEffect,
  useEffectEvent,
  useRef,
  useState,
} from "react";
import { isRecordingUpload } from "@/lib/attachments/file-types";
import { MAX_CONCURRENT_UPLOADS } from "@/lib/attachments/limits";
import {
  deleteUpload,
  MAX_FILES,
  RecordingGoneError,
  readRecording,
  rejectReason,
  TOO_MANY_FILES,
  transcribeRecording,
  transcriptionProblem,
  UploadError,
  type UploadedAttachment,
  type UploadProblem,
  uploadAttachment,
  uploadProblemText,
  uploadRecording,
} from "@/lib/chat-ui/uploads";
import type { RecordingState } from "@/lib/transcription/protocol";
import {
  forgetRecordings,
  keepRecording,
  keptRecordings,
} from "./draft-recordings";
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
 *
 * An audio or video file is uploaded, then transcribed, which takes seconds
 * to minutes: its card stays `processing` and the server is asked how it is
 * going. The message waits for it like for any upload. It is kept with the
 * chat's draft (`draft-recordings.ts`), so a reload, another chat or a closed
 * tab does not lose it, and a failed one is tried again without uploading.
 */

const PROCESSING_DELAY_MS = 500;
/** How often the server is asked about recordings being transcribed. */
const RECORDING_POLL_MS = 2000;
/** Until a recording is offered again while others are being transcribed. */
const RECORDING_TURN_MS = 30_000;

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
  /** A recording the server has whole; `processing` is its transcription. */
  recordingId?: string;
  /** The server said it is working on the transcript: ask until it is done. */
  transcribing?: boolean;
}

interface Pending {
  file: File;
  controller: AbortController;
}

/**
 * `alive` is an element of the composer's screen: its uploads are stopped
 * when the screen unmounts, not while the chat area keeps it hidden.
 */
export function useDraftAttachments(
  alive: RefObject<HTMLElement | null>,
  {
    chatKey,
    recordings = false,
    onCharged,
  }: {
    /** Whose draft this is, as in `useDraft`. */
    chatKey: string;
    /** The server transcribes audio and video. */
    recordings?: boolean;
    /** A transcription was charged, or settled. */
    onCharged?: () => void;
  },
) {
  const t = useTranslations("chat");
  const tErrors = useTranslations("chat.uploadErrors");
  const [items, setItems] = useState<DraftAttachment[]>([]);
  const pending = useRef(new Map<string, Pending>());
  // Uploads waiting for a free slot, oldest first, and how many are in flight.
  const waiting = useRef<string[]>([]);
  const inFlight = useRef(0);
  // Recordings waiting to be transcribed after others, by their card.
  const turns = useRef(new Map<string, ReturnType<typeof setTimeout>>());
  /** The screen is gone for good, not hidden. */
  const gone = useRef(false);

  useEffect(() => {
    const uploads = pending.current;
    const waitingTurns = turns.current;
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
        gone.current = true;
        for (const timer of waitingTurns.values()) {
          clearTimeout(timer);
        }
      }, 0);
    };
  }, [alive]);

  // The recordings of this chat's draft that an earlier page left.
  const restore = useEffectEvent((key: string) => {
    const kept = keptRecordings(key);
    if (kept.length === 0) {
      return;
    }
    setItems((current) => [
      ...current,
      ...kept
        .filter(({ id }) => !current.some((item) => item.recordingId === id))
        .map(
          ({ id, name, size, mediaType }): DraftAttachment => ({
            localId: id,
            name,
            size,
            mediaType,
            previewUrl: null,
            state: "processing",
            progress: 1,
            recordingId: id,
            transcribing: true,
          }),
        ),
    ]);
  });
  useEffect(() => {
    restore(chatKey);
  }, [chatKey]);

  const ask = useEffectEvent(async (ids: readonly string[]) => {
    await Promise.all(
      ids.map(async (id) => {
        const state = await readRecording(id).catch(() => null);
        // Not reachable just now: the next question may be.
        if (state) {
          show(id, state);
        }
      }),
    );
  });
  const asking = items
    .flatMap((item) =>
      item.transcribing && item.recordingId ? [item.recordingId] : [],
    )
    .join(" ");
  useEffect(() => {
    if (!asking) {
      return;
    }
    let timer: ReturnType<typeof setTimeout> | undefined;
    let stopped = false;
    const next = () => {
      ask(asking.split(" ")).finally(() => {
        if (!stopped) {
          timer = setTimeout(next, RECORDING_POLL_MS);
        }
      });
    };
    next();
    return () => {
      stopped = true;
      clearTimeout(timer);
    };
  }, [asking]);

  /** Put what the server says about a recording on its card. */
  function show(id: string, answer: RecordingState | { state: "gone" }) {
    if (answer.state === "transcribing") {
      return;
    }
    if (answer.state === "gone") {
      forgetRecordings(chatKey, [id]);
      setItems((current) => current.filter((item) => item.recordingId !== id));
      return;
    }
    if (answer.state === "ready") {
      const { attachment } = answer;
      setItems((current) =>
        current.map((item) => {
          if (item.recordingId !== id) {
            return item;
          }
          // The recording's own size, which the download gives back.
          attachmentDimensions.set(attachment.url, { size: item.size });
          return {
            ...item,
            state: "done",
            transcribing: false,
            uploaded: attachment,
          };
        }),
      );
    } else if (answer.error === "not_started") {
      // Left between the upload and the start, or refused then: ask again,
      // and it starts or says why not.
      const item = items.find((entry) => entry.recordingId === id);
      if (item) {
        transcribe(item.localId, id);
      }
      return;
    } else {
      failRecording(id, transcriptionProblem(answer.error), {
        final: answer.error === "unreadable",
      });
    }
    onCharged?.();
  }

  function failRecording(
    id: string,
    problem: UploadProblem,
    { final }: { final: boolean },
  ) {
    setItems((current) =>
      current.map((item) =>
        item.recordingId === id
          ? {
              ...item,
              state: "error",
              transcribing: false,
              error: uploadProblemText(tErrors, problem),
              rejected: final,
            }
          : item,
      ),
    );
  }

  /** Have an uploaded recording transcribed, the first time or again. */
  function transcribe(localId: string, id: string) {
    update(localId, {
      state: "processing",
      progress: 1,
      error: undefined,
      recordingId: id,
      transcribing: false,
    });
    transcribeRecording(id)
      .then((answer) => {
        if (answer.state === "transcribing") {
          update(localId, { transcribing: true });
          onCharged?.();
        } else {
          show(id, answer);
        }
      })
      .catch((error: unknown) => {
        const problem: UploadProblem =
          error instanceof UploadError
            ? error.problem
            : { key: "failedTryAgain" };
        if (problem.key === "tooManyTranscriptions") {
          if (gone.current) {
            return;
          }
          turns.current.set(
            localId,
            setTimeout(() => transcribe(localId, id), RECORDING_TURN_MS),
          );
          return;
        }
        if (error instanceof RecordingGoneError) {
          // Trying again uploads it again, while this page has the file.
          forgetRecordings(chatKey, [id]);
          update(localId, {
            state: "error",
            error: uploadProblemText(tErrors, problem),
            recordingId: undefined,
            rejected: !pending.current.has(localId),
          });
          return;
        }
        failRecording(id, problem, {
          // The server has looked at the file and dropped it.
          final:
            problem.key === "invalidFile" || problem.key === "recordingTooLong",
        });
      });
  }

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
    const recording = recordings && isRecordingUpload(file);
    const sent = recording
      ? uploadRecording(file, {
          signal: controller.signal,
          onProgress: (progress) => update(localId, { progress }),
        }).then((id) => {
          keepRecording(chatKey, {
            id,
            name: file.name,
            size: file.size,
            mediaType: file.type,
          });
          transcribe(localId, id);
        })
      : sendFile(localId, file, controller.signal);
    sent
      .catch((error: unknown) => {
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

  function sendFile(localId: string, file: File, signal: AbortSignal) {
    let timer: ReturnType<typeof setTimeout> | undefined;
    signal.addEventListener("abort", () => clearTimeout(timer), {
      once: true,
    });
    return uploadAttachment(file, {
      signal,
      onProgress: (progress) => update(localId, { progress }),
      onSent: () => {
        timer = setTimeout(
          () => update(localId, { state: "processing", progress: 1 }),
          PROCESSING_DELAY_MS,
        );
      },
    })
      .then((uploaded) => {
        attachmentDimensions.set(uploaded.url, {
          width: uploaded.width ?? undefined,
          height: uploaded.height ?? undefined,
          // The picked file's size, which the download gives back; the
          // server's `size` is what the model reads (a converted PDF).
          size: file.size,
        });
        update(localId, { state: "done", progress: 1, uploaded });
      })
      .finally(() => clearTimeout(timer));
  }

  function add(files: readonly File[]) {
    const room = Math.max(0, MAX_FILES - items.length);
    const added: DraftAttachment[] = files.map((file, index) => {
      const problem =
        index >= room ? TOO_MANY_FILES : rejectReason(file, { recordings });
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
    clearTimeout(turns.current.get(localId));
    if (item?.recordingId) {
      forgetRecordings(chatKey, [item.recordingId]);
    }
    const stored = item?.uploaded?.id ?? item?.recordingId;
    if (stored) {
      deleteUpload(stored);
    }
    if (item?.previewUrl) {
      URL.revokeObjectURL(item.previewUrl);
    }
    setItems((current) => current.filter((entry) => entry.localId !== localId));
  }

  function retry(localId: string) {
    const stored = items.find((item) => item.localId === localId)?.recordingId;
    if (stored) {
      transcribe(localId, stored);
      return;
    }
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
    for (const item of items) {
      // Failed, and the message went without it.
      if (item.recordingId && !item.uploaded) {
        deleteUpload(item.recordingId);
      }
    }
    forgetRecordings(
      chatKey,
      items.flatMap((item) => item.recordingId ?? []),
    );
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
