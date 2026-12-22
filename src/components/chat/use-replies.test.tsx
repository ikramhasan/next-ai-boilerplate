// @vitest-environment jsdom
import { act, renderHook } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { useReplies } from "./use-replies";

const KEY = "chat-draft:chat:replies";
const PASSAGE = { messageId: "m", start: 0, raw: "words", quote: "words" };

beforeEach(() => {
  localStorage.clear();
  vi.stubGlobal("matchMedia", () => ({ matches: false }));
});

function stored(): { id: string; text: string }[] {
  return JSON.parse(localStorage.getItem(KEY) ?? "[]");
}

function add(
  replies: { current: ReturnType<typeof useReplies> },
  text: string,
) {
  act(() => replies.current.begin(PASSAGE));
  act(() => replies.current.write(text));
  act(() => replies.current.close({ keep: true }));
}

/** What the browser tells this tab when another one writes. */
function fromAnotherTab(value: unknown[]) {
  localStorage.setItem(KEY, JSON.stringify(value));
  act(() => {
    window.dispatchEvent(new StorageEvent("storage", { key: KEY }));
  });
}

describe("useReplies", () => {
  it("keeps a reply that is left, and one being written when the chat is", () => {
    const { result, unmount } = renderHook(() => useReplies("chat"));
    add(result, "one");
    act(() => result.current.begin(PASSAGE));
    act(() => result.current.write("dropped"));
    act(() => result.current.close({ keep: false }));
    act(() => result.current.begin(PASSAGE));
    act(() => result.current.write("two"));
    unmount();
    expect(stored().map((reply) => reply.text)).toEqual(["one", "two"]);
  });

  it("takes every reply once, the open one included", () => {
    const { result } = renderHook(() => useReplies("chat"));
    add(result, "one");
    act(() => result.current.begin(PASSAGE));
    act(() => result.current.write("two"));
    act(() => {
      expect(result.current.take().map((reply) => reply.text)).toEqual([
        "one",
        "two",
      ]);
    });
    expect(result.current.pending).toBe(false);
    expect(stored()).toEqual([]);
  });

  it("follows another tab, and never brings back what it sent", () => {
    const { result } = renderHook(() => useReplies("chat"));
    add(result, "one");
    const [one] = stored();
    fromAnotherTab([one, { ...PASSAGE, id: "x", text: "theirs" }]);
    add(result, "two");
    expect(stored().map((reply) => reply.text)).toEqual([
      "one",
      "theirs",
      "two",
    ]);

    act(() => result.current.open("x", { hover: true }));
    fromAnotherTab([]);
    expect(result.current.editing).toBeNull();
    act(() => result.current.close({ keep: true }));
    expect(stored()).toEqual([]);
  });
});
