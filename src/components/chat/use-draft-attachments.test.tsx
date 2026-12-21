// @vitest-environment jsdom
import { act, renderHook } from "@testing-library/react";
import { NextIntlClientProvider } from "next-intl";
import type { ReactNode } from "react";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { MESSAGES } from "@/i18n/messages";
import { MAX_CONCURRENT_UPLOADS } from "@/lib/attachments/limits";
import type { UploadedAttachment } from "@/lib/chat-ui/uploads";

type Options = { onSent?: () => void; signal?: AbortSignal };
type Started = {
  name: string;
  options: Options;
  resolve: (uploaded: UploadedAttachment) => void;
  reject: (error: unknown) => void;
};

const started: Started[] = [];
const deleted: string[] = [];

vi.mock("@/lib/chat-ui/uploads", async (original) => ({
  ...(await original<typeof import("@/lib/chat-ui/uploads")>()),
  uploadAttachment: (file: File, options: Options = {}) =>
    new Promise<UploadedAttachment>((resolve, reject) => {
      started.push({ name: file.name, options, resolve, reject });
      options.signal?.addEventListener("abort", () =>
        reject(new DOMException("cancelled", "AbortError")),
      );
    }),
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

const renderDraft = (alive = screenElement()) =>
  renderHook(() => useDraftAttachments(alive), { wrapper: Messages });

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
