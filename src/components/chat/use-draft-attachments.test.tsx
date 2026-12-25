// @vitest-environment jsdom
import { act, renderHook } from "@testing-library/react";
import { NextIntlClientProvider } from "next-intl";
import type { ReactNode } from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { MESSAGES } from "@/i18n/messages";
import { MAX_CONCURRENT_UPLOADS } from "@/lib/attachments/limits";
import {
  RecordingGoneError,
  UploadError,
  type UploadedAttachment,
} from "@/lib/chat-ui/uploads";
import type { RecordingState } from "@/lib/transcription/protocol";

type Options = { onSent?: () => void; signal?: AbortSignal };
type Started = {
  name: string;
  options: Options;
  resolve: (uploaded: UploadedAttachment) => void;
  reject: (error: unknown) => void;
};

const started: Started[] = [];
const deleted: string[] = [];
/** What the server says about recordings, by id. */
const answers = new Map<string, RecordingState | { state: "gone" }>();
const transcribed: string[] = [];
let refusal: Error | null = null;

vi.mock("@/lib/chat-ui/uploads", async (original) => ({
  ...(await original<typeof import("@/lib/chat-ui/uploads")>()),
  uploadAttachment: (file: File, options: Options = {}) =>
    new Promise<UploadedAttachment>((resolve, reject) => {
      started.push({ name: file.name, options, resolve, reject });
      options.signal?.addEventListener("abort", () =>
        reject(new DOMException("cancelled", "AbortError")),
      );
    }),
  uploadRecording: async (file: File) => `rec-${file.name}`,
  transcribeRecording: async (id: string) => {
    transcribed.push(id);
    if (refusal) {
      throw refusal;
    }
    return { state: "transcribing" };
  },
  readRecording: async (id: string) =>
    answers.get(id) ?? { state: "transcribing" },
  deleteUpload: (id: string) => {
    deleted.push(id);
  },
}));

const { useDraftAttachments } = await import("./use-draft-attachments");

function Messages({ children }: { children: ReactNode }) {
  return (
    <NextIntlClientProvider locale="en" messages={MESSAGES.en}>
      {children}
    </NextIntlClientProvider>
  );
}

/** An element of the composer's screen, in the document. */
function screenElement() {
  const element = document.createElement("div");
  document.body.append(element);
  return { current: element };
}

const charged = vi.fn();
const renderDraft = (alive = screenElement(), chatKey = "new") =>
  renderHook(
    () =>
      useDraftAttachments(alive, {
        chatKey,
        recordings: true,
        onCharged: charged,
      }),
    { wrapper: Messages },
  );

const file = (name: string) =>
  new File(["x"], name, { type: "application/pdf" });

const uploaded = (name: string): UploadedAttachment => ({
  id: `id-${name}`,
  url: `/api/attachments/${name}`,
  thumbnailUrl: null,
  mediaType: "application/pdf",
  size: 1,
  width: null,
  height: null,
  filename: name,
  animated: false,
  pages: 1,
  truncated: false,
});

const names = () => started.map((upload) => upload.name);

/** Settle one started upload and let the hook react. */
async function settle(run: () => void) {
  await act(async () => {
    run();
    await Promise.resolve();
  });
}

function upload(name: string): Started {
  const found = started.find((entry) => entry.name === name);
  if (!found) {
    throw new Error(`${name} was not started`);
  }
  return found;
}

describe("useDraftAttachments", () => {
  beforeEach(() => {
    started.length = 0;
    deleted.length = 0;
  });

  it("sends no more files at once than the server takes, the rest in order", async () => {
    const { result } = renderDraft();
    const all = Array.from(
      { length: MAX_CONCURRENT_UPLOADS + 3 },
      (_, index) => `${index}.pdf`,
    );
    act(() => result.current.add(all.map(file)));
    expect(names()).toEqual(all.slice(0, MAX_CONCURRENT_UPLOADS));
    // Waiting files already show as uploading, and Send stays disabled.
    expect(
      result.current.items.every((item) => item.state === "uploading"),
    ).toBe(true);
    expect(result.current.uploading).toBe(true);

    // One finishes: the next one in line starts.
    await settle(() => upload("0.pdf").resolve(uploaded("0.pdf")));
    expect(names()).toEqual(all.slice(0, MAX_CONCURRENT_UPLOADS + 1));
    // One fails: its slot is freed too.
    await settle(() => upload("1.pdf").reject(new Error("network")));
    expect(names()).toEqual(all.slice(0, MAX_CONCURRENT_UPLOADS + 2));
    expect(result.current.items[1]?.state).toBe("error");
  });

  it("never sends a file removed while it waited, and frees the slot of one cancelled in flight", async () => {
    const { result } = renderDraft();
    const all = Array.from(
      { length: MAX_CONCURRENT_UPLOADS + 2 },
      (_, index) => `${index}.pdf`,
    );
    act(() => result.current.add(all.map(file)));
    const waitingFirst = result.current.items[MAX_CONCURRENT_UPLOADS];
    const inFlight = result.current.items[0];
    if (!(waitingFirst && inFlight)) {
      throw new Error("items missing");
    }
    // Remove the first waiting file, then cancel one in flight.
    act(() => result.current.remove(waitingFirst.localId));
    await settle(() => result.current.remove(inFlight.localId));
    expect(upload("0.pdf").options.signal?.aborted).toBe(true);
    // The freed slot goes to the file after the removed one.
    expect(names()).toEqual([
      ...all.slice(0, MAX_CONCURRENT_UPLOADS),
      all[MAX_CONCURRENT_UPLOADS + 1],
    ]);
    expect(result.current.items.map((item) => item.name)).toEqual(
      all.filter((name) => name !== "0.pdf" && name !== waitingFirst.name),
    );
  });

  it("turns a sent file to processing only when the answer is slow", async () => {
    vi.useFakeTimers();
    try {
      const { result } = renderDraft();
      act(() => result.current.add([file("slow.pdf"), file("fast.pdf")]));
      act(() => {
        upload("slow.pdf").options.onSent?.();
        upload("fast.pdf").options.onSent?.();
      });
      await settle(() => upload("fast.pdf").resolve(uploaded("fast.pdf")));
      act(() => {
        vi.advanceTimersByTime(600);
      });
      const [slow, fast] = result.current.items;
      expect(slow?.state).toBe("processing");
      expect(fast?.state).toBe("done");
      expect(result.current.uploading).toBe(true);
    } finally {
      vi.useRealTimers();
    }
  });

  it("goes on uploading while its screen is hidden, and stops once it is gone", async () => {
    vi.useFakeTimers();
    try {
      // Hidden by the chat area: unmounted effects, elements still there.
      const kept = screenElement();
      const hidden = renderDraft(kept);
      act(() => hidden.result.current.add([file("kept.pdf")]));
      hidden.unmount();
      await act(async () => {
        vi.runAllTimers();
      });
      expect(upload("kept.pdf").options.signal?.aborted).toBe(false);

      // Unmounted for good: its elements left the document.
      const gone = screenElement();
      const removed = renderDraft(gone);
      act(() => removed.result.current.add([file("gone.pdf")]));
      gone.current.remove();
      removed.unmount();
      await act(async () => {
        vi.runAllTimers();
      });
      expect(upload("gone.pdf").options.signal?.aborted).toBe(true);
    } finally {
      vi.useRealTimers();
    }
  });
});

describe("recordings in a draft", () => {
  const KEY = "chat-draft:new:recordings";
  const song = (name: string) => new File(["x"], name, { type: "audio/mpeg" });
  const ready = (id: string): RecordingState => ({
    state: "ready",
    attachment: { ...uploaded(id), id, mediaType: "audio/mpeg", pages: null },
  });
  const tick = () =>
    act(async () => {
      await vi.advanceTimersByTimeAsync(2100);
    });

  beforeEach(() => {
    vi.useFakeTimers();
    localStorage.clear();
    answers.clear();
    transcribed.length = 0;
    deleted.length = 0;
    refusal = null;
    charged.mockClear();
  });
  afterEach(() => {
    vi.useRealTimers();
  });

  it("holds the message until the transcript is there, then sends it", async () => {
    const { result, unmount } = renderDraft();
    await act(async () => result.current.add([song("a.mp3")]));
    await tick();
    expect(result.current.items[0]).toMatchObject({
      state: "processing",
      recordingId: "rec-a.mp3",
    });
    expect(result.current.uploading).toBe(true);
    answers.set("rec-a.mp3", ready("rec-a.mp3"));
    await tick();
    expect(result.current.uploading).toBe(false);
    expect(result.current.ready).toBe(1);
    // Charged when it started and again when it settled.
    expect(charged).toHaveBeenCalledTimes(2);
    let taken: UploadedAttachment[] = [];
    act(() => {
      taken = result.current.take();
    });
    expect(taken.map(({ id }) => id)).toEqual(["rec-a.mp3"]);
    expect(localStorage.getItem(KEY)).toBeNull();
    unmount();
  });

  it("is still there after a reload, in the same chat only", async () => {
    const first = renderDraft();
    await act(async () => first.result.current.add([song("a.mp3")]));
    first.unmount();

    const other = renderDraft(screenElement(), "another-chat");
    await tick();
    expect(other.result.current.items).toHaveLength(0);
    other.unmount();

    const again = renderDraft();
    expect(again.result.current.items[0]).toMatchObject({
      name: "a.mp3",
      state: "processing",
    });
    answers.set("rec-a.mp3", ready("rec-a.mp3"));
    await tick();
    expect(again.result.current.ready).toBe(1);
    // It was not uploaded or started a second time.
    expect(transcribed).toEqual(["rec-a.mp3"]);
    again.unmount();
  });

  it("drops one the server no longer has", async () => {
    localStorage.setItem(
      KEY,
      JSON.stringify([
        { id: "old", name: "old.mp3", size: 1, mediaType: "audio/mpeg" },
        { nonsense: true },
      ]),
    );
    answers.set("old", { state: "gone" });
    const { result, unmount } = renderDraft();
    await tick();
    expect(result.current.items).toHaveLength(0);
    expect(localStorage.getItem(KEY)).toBeNull();
    unmount();
  });

  it("tries a failed one again without uploading, unless it is the file", async () => {
    const { result, unmount } = renderDraft();
    await act(async () => result.current.add([song("a.mp3")]));
    answers.set("rec-a.mp3", { state: "failed", error: "unavailable" });
    await tick();
    const [item] = result.current.items;
    expect(item).toMatchObject({ state: "error", rejected: false });
    expect(item?.error).toBe("It couldn't be transcribed. Try again.");
    answers.clear();
    await act(async () => result.current.retry(item?.localId ?? ""));
    expect(transcribed).toEqual(["rec-a.mp3", "rec-a.mp3"]);
    expect(result.current.items[0]?.state).toBe("processing");
    answers.set("rec-a.mp3", { state: "failed", error: "unreadable" });
    await tick();
    expect(result.current.items[0]).toMatchObject({
      state: "error",
      rejected: true,
    });
    unmount();
  });

  it("says why it was not started, and removes it from the server", async () => {
    refusal = new UploadError({ key: "notEnoughCredits" }, false);
    const { result, unmount } = renderDraft();
    await act(async () => result.current.add([song("a.mp3")]));
    const [item] = result.current.items;
    expect(item).toMatchObject({
      state: "error",
      error: "Not enough credits for a recording this long.",
    });
    act(() => result.current.remove(item?.localId ?? ""));
    expect(deleted).toEqual(["rec-a.mp3"]);
    expect(localStorage.getItem(KEY)).toBeNull();
    unmount();
  });

  it("starts one that a reload left before it started", async () => {
    localStorage.setItem(
      KEY,
      JSON.stringify([
        { id: "left", name: "a.mp3", size: 1, mediaType: "audio/mpeg" },
      ]),
    );
    answers.set("left", { state: "failed", error: "not_started" });
    const { unmount } = renderDraft();
    await act(async () => {
      await vi.advanceTimersByTimeAsync(10);
    });
    expect(transcribed).toEqual(["left"]);
    unmount();
  });

  it("uploads again when the server no longer has it", async () => {
    refusal = new RecordingGoneError();
    const { result, unmount } = renderDraft();
    await act(async () => result.current.add([song("a.mp3")]));
    const [item] = result.current.items;
    expect(item).toMatchObject({ state: "error", rejected: false });
    expect(item?.recordingId).toBeUndefined();
    expect(localStorage.getItem(KEY)).toBeNull();
    refusal = null;
    await act(async () => result.current.retry(item?.localId ?? ""));
    expect(result.current.items[0]).toMatchObject({
      state: "processing",
      recordingId: "rec-a.mp3",
    });
    unmount();
  });

  it("stops waiting for a turn when removed", async () => {
    refusal = new UploadError({ key: "tooManyTranscriptions" }, true);
    const { result, unmount } = renderDraft();
    await act(async () => result.current.add([song("a.mp3")]));
    act(() => result.current.remove(result.current.items[0]?.localId ?? ""));
    await act(async () => {
      await vi.advanceTimersByTimeAsync(31_000);
    });
    expect(transcribed).toHaveLength(1);
    unmount();
  });

  it("waits its turn while others are transcribed", async () => {
    refusal = new UploadError({ key: "tooManyTranscriptions" }, true);
    const { result, unmount } = renderDraft();
    await act(async () => result.current.add([song("a.mp3")]));
    expect(result.current.items[0]?.state).toBe("processing");
    refusal = null;
    // An earlier try failed: asking how it is going would say so again.
    answers.set("rec-a.mp3", { state: "failed", error: "unavailable" });
    await act(async () => {
      await vi.advanceTimersByTimeAsync(29_000);
    });
    expect(result.current.items[0]?.state).toBe("processing");
    answers.clear();
    await act(async () => {
      await vi.advanceTimersByTimeAsync(1100);
    });
    expect(transcribed).toHaveLength(2);
    answers.set("rec-a.mp3", ready("rec-a.mp3"));
    await tick();
    expect(result.current.ready).toBe(1);
    unmount();
  });

  it("removes a failed one when the message goes without it", async () => {
    const { result, unmount } = renderDraft();
    await act(async () => result.current.add([song("a.mp3")]));
    answers.set("rec-a.mp3", { state: "failed", error: "unavailable" });
    await tick();
    act(() => {
      result.current.take();
    });
    expect(deleted).toEqual(["rec-a.mp3"]);
    unmount();
  });
});
