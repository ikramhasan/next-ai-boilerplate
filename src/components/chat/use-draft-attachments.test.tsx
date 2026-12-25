// @vitest-environment jsdom
import { act, renderHook } from "@testing-library/react";
import { NextIntlClientProvider } from "next-intl";
import type { ReactNode } from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { MESSAGES } from "@/i18n/messages";
import { MAX_CONCURRENT_UPLOADS } from "@/lib/attachments/limits";
import { forgetPastes } from "@/lib/chat-ui/pasted-text";
import {
  MAX_FILES,
  RecordingGoneError,
  UploadError,
  type UploadedAttachment,
} from "@/lib/chat-ui/uploads";
import type { RecordingState } from "@/lib/transcription/protocol";
import type { DraftAttachment } from "./use-draft-attachments";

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
    localStorage.clear();
    sessionStorage.clear();
    forgetPastes();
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
    expect(result.current.held).toBe(true);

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
      expect(result.current.held).toBe(true);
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

  const LONG = "A line of a long paste.\r\n".repeat(400);
  const LONG_LF = LONG.replaceAll("\r\n", "\n");

  function only(items: readonly DraftAttachment[]): DraftAttachment {
    const [item, ...rest] = items;
    if (!item || rest.length > 0) {
      throw new Error(`expected one item, got ${items.length}`);
    }
    return item;
  }

  it("attaches a long paste, leaves a short one, and names each", () => {
    const { result } = renderDraft();
    act(() => expect(result.current.addPaste("Two words")).toBeNull());
    expect(result.current.items).toEqual([]);
    act(() => expect(result.current.addPaste(LONG)).not.toBeNull());
    act(() => expect(result.current.addPaste(LONG)).not.toBeNull());
    expect(names()).toEqual(["Pasted text.txt", "Pasted text 2.txt"]);
    expect(result.current.items[0]?.paste?.text).toBe(LONG_LF);
  });

  it("names a paste after what it holds", () => {
    const { result } = renderDraft();
    const json = JSON.stringify(Array.from({ length: 3000 }, (_, i) => i));
    act(() => expect(result.current.addPaste(json)).toBe("Pasted text.json"));
    expect(result.current.items[0]?.mediaType).toBe("application/json");
    // Windows line ends hide nothing.
    const notes = `# Notes\r\n\r\n${"## Part\r\n\r\n".repeat(600)}`;
    act(() => expect(result.current.addPaste(notes)).toBe("Pasted text.md"));
  });

  it("leaves a paste to the field when no more files fit", () => {
    const { result } = renderDraft();
    act(() =>
      result.current.add(
        Array.from({ length: MAX_FILES }, (_, index) => file(`${index}.pdf`)),
      ),
    );
    act(() => expect(result.current.addPaste(LONG)).toBeNull());
    expect(result.current.items).toHaveLength(MAX_FILES);
  });

  it("holds the message while a paste's upload has failed, not for another file", async () => {
    const { result } = renderDraft();
    act(() => result.current.add([file("a.pdf")]));
    await settle(() => upload("a.pdf").reject(new Error("network")));
    expect(result.current.held).toBe(false);
    act(() => void result.current.addPaste(LONG));
    await settle(() => upload("Pasted text.txt").reject(new Error("network")));
    expect(result.current.held).toBe(true);
    const paste = result.current.items[1];
    act(() => result.current.retry(paste?.localId ?? ""));
    await settle(() => started.at(-1)?.resolve(uploaded("Pasted text.txt")));
    expect(result.current.held).toBe(false);
  });

  it("gives a paste's text back and deletes its upload", async () => {
    const { result } = renderDraft();
    act(() => void result.current.addPaste(LONG));
    await settle(() =>
      upload("Pasted text.txt").resolve(uploaded("Pasted text.txt")),
    );
    let text: string | undefined;
    act(() => {
      text = result.current.takeText(only(result.current.items).localId);
    });
    expect(text).toBe(LONG_LF);
    expect(result.current.items).toEqual([]);
    expect(deleted).toEqual(["id-Pasted text.txt"]);
    expect(localStorage.length).toBe(0);
  });

  it("uploads a paste again after a reload, until it is sent", async () => {
    const first = renderDraft(undefined, "chat-1");
    act(() => void first.result.current.addPaste(LONG));
    first.unmount();

    const second = renderDraft(undefined, "chat-1");
    expect(only(second.result.current.items).paste?.text).toBe(LONG_LF);
    expect(names()).toEqual(["Pasted text.txt", "Pasted text.txt"]);
    await settle(() => started.at(-1)?.resolve(uploaded("Pasted text.txt")));
    act(() => expect(second.result.current.take()).toHaveLength(1));
    second.unmount();

    // Another chat never had it, and this one no longer does.
    expect(renderDraft(undefined, "chat-2").result.current.items).toEqual([]);
    expect(renderDraft(undefined, "chat-1").result.current.items).toEqual([]);
  });

  it("brings the files of a message back, a paste with its text", async () => {
    const part = (id: string, filename: string) => ({
      url: `/api/attachments/${id}`,
      mediaType: "text/plain",
      filename,
    });
    const pasteId = "00000000-0000-4000-8000-000000000001";
    const otherId = "00000000-0000-4000-8000-000000000002";
    const { result } = renderDraft();
    act(() => void result.current.addPaste(LONG));
    await settle(() =>
      upload("Pasted text.txt").resolve({
        ...uploaded("Pasted text.txt"),
        url: `/api/attachments/${pasteId}`,
      }),
    );
    act(() => void result.current.take());
    act(() =>
      result.current.putBack([
        part(pasteId, "Pasted text.txt"),
        part(otherId, "notes.txt"),
      ]),
    );
    expect(
      result.current.items.map((item) => [item.name, item.paste?.text]),
    ).toEqual([
      ["Pasted text.txt", LONG_LF],
      ["notes.txt", undefined],
    ]);
    expect(result.current.ready).toBe(2);
    act(() => expect(result.current.take()).toHaveLength(2));
  });

  /** A reload: this tab's memory is gone, storage stays. */
  const reload = forgetPastes;

  async function pasteDone(hook: ReturnType<typeof renderDraft>["result"]) {
    act(() => void hook.current.addPaste(LONG));
    await settle(() => started.at(-1)?.resolve(uploaded("Pasted text.txt")));
  }

  it("does not upload a paste again when its chat is left and opened", async () => {
    const first = renderDraft();
    await pasteDone(first.result);
    first.unmount();
    const second = renderDraft();
    expect(only(second.result.current.items).state).toBe("done");
    second.unmount();
    reload();
    const third = renderDraft();
    expect(only(third.result.current.items).paste?.text).toBe(LONG_LF);
    expect(started).toHaveLength(1);
  });

  it("keeps a paste too long to store: its text in the tab, its file after a reload", async () => {
    const huge = LONG_LF.repeat(250);
    const first = renderDraft();
    act(() => void first.result.current.addPaste(huge));
    await settle(() => started.at(-1)?.resolve(uploaded("Pasted text.txt")));
    first.unmount();
    const second = renderDraft();
    expect(only(second.result.current.items).paste?.text).toBe(huge);
    second.unmount();
    reload();
    const third = renderDraft();
    const item = only(third.result.current.items);
    expect([item.state, item.paste?.text]).toEqual(["done", undefined]);
    third.unmount();
    // The tab closed, too.
    reload();
    sessionStorage.clear();
    const fourth = renderDraft();
    expect(only(fourth.result.current.items).state).toBe("done");
    act(() => expect(fourth.result.current.take()).toHaveLength(1));
  });

  it("leaves another tab's paste alone", async () => {
    const a = renderDraft();
    await pasteDone(a.result);
    // The other tab has a memory of its own, and pasted before it saw this.
    reload();
    const b = renderDraft(undefined, "chat-b");
    b.unmount();
    const key = Object.keys(localStorage)[0] ?? "";
    const other = key.replace(/[^:]+$/, "other");
    localStorage.setItem(
      other,
      (localStorage.getItem(key) ?? "").replace(/"id":"[^"]+"/, '"id":"other"'),
    );
    act(() => void a.result.current.take());
    expect(Object.keys(localStorage)).toEqual([other]);
  });

  it("never shares an upload with another tab", async () => {
    const a = renderDraft();
    await pasteDone(a.result);
    // Another tab: its own memory and session, the same storage.
    reload();
    sessionStorage.clear();
    const b = renderDraft();
    const shown = only(b.result.current.items);
    expect([shown.state, shown.paste?.text]).toEqual(["uploading", LONG_LF]);
    await settle(() =>
      started.at(-1)?.resolve({ ...uploaded("p"), id: "b-upload" }),
    );
    act(() => b.result.current.remove(shown.localId));
    expect(deleted).toEqual(["b-upload"]);
    act(() =>
      expect(a.result.current.take()[0]?.id).toBe("id-Pasted text.txt"),
    );
  });

  it("restores no more pastes than a message holds, and keeps the rest", () => {
    for (let index = 0; index < MAX_FILES + 1; index++) {
      const { result, unmount } = renderDraft(undefined, "other");
      act(() => void result.current.addPaste(LONG));
      unmount();
      const [key = ""] = Object.keys(localStorage).filter((name) =>
        name.includes(":other:"),
      );
      const id = `paste-${index}`;
      localStorage.setItem(
        `chat-draft:new:paste:${id}`,
        (localStorage.getItem(key) ?? "").replace(
          /"id":"[^"]+"/,
          `"id":"${id}"`,
        ),
      );
      localStorage.removeItem(key);
      reload();
    }
    const { result } = renderDraft();
    expect(result.current.items).toHaveLength(MAX_FILES);
    expect(localStorage).toHaveLength(MAX_FILES + 1);
  });

  it("uploads the pastes of a message again when the server lost them", async () => {
    const { result } = renderDraft();
    act(() => void result.current.addPaste(LONG));
    const url = "/api/attachments/00000000-0000-4000-8000-000000000004";
    await settle(() =>
      started.at(-1)?.resolve({ ...uploaded("Pasted text.txt"), url }),
    );
    act(() => void result.current.take());
    act(() =>
      result.current.putBack(
        [
          { url, mediaType: "text/plain" },
          {
            url: "/api/attachments/00000000-0000-4000-8000-000000000005",
            mediaType: "image/webp",
            filename: "chart.png",
          },
        ],
        true,
      ),
    );
    // Any of the others may be the one that is gone: attached again by hand.
    expect(result.current.items.map((item) => item.state)).toEqual([
      "uploading",
      "error",
    ]);
    expect(started).toHaveLength(2);
  });

  it("uploads a paste again before sending when its upload may be gone", async () => {
    vi.useFakeTimers({ toFake: ["Date"] });
    try {
      const { result } = renderDraft();
      await pasteDone(result);
      expect(result.current.refresh()).toBe(false);
      vi.setSystemTime(Date.now() + 23 * 60 * 60 * 1000);
      act(() => expect(result.current.refresh()).toBe(true));
      expect(result.current.held).toBe(true);
      await settle(() =>
        started.at(-1)?.resolve({ ...uploaded("p"), id: "again" }),
      );
      expect(result.current.refresh()).toBe(false);
      act(() => expect(result.current.take()[0]?.id).toBe("again"));
    } finally {
      vi.useRealTimers();
    }
  });

  it("takes a file that came back to a full composer once there is room", () => {
    const { result } = renderDraft();
    act(() =>
      result.current.add(
        Array.from({ length: MAX_FILES }, (_, index) => file(`${index}.pdf`)),
      ),
    );
    act(() =>
      result.current.putBack([
        {
          url: "/api/attachments/00000000-0000-4000-8000-000000000003",
          mediaType: "text/plain",
          filename: "notes.txt",
        },
      ]),
    );
    expect(result.current.items.at(-1)?.state).toBe("error");
    act(() => result.current.remove(result.current.items[0]?.localId ?? ""));
    expect(result.current.items.at(-1)?.state).toBe("done");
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
    expect(result.current.held).toBe(true);
    answers.set("rec-a.mp3", ready("rec-a.mp3"));
    await tick();
    expect(result.current.held).toBe(false);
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
