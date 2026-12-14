// @vitest-environment jsdom
import { act, renderHook } from "@testing-library/react";
import { describe, expect, it } from "vitest";
import { THEME_CHANGE_EVENT, THEME_STORAGE_KEY } from "@/lib/theme";
import { useTheme } from "./use-theme";

describe("useTheme", () => {
  it('defaults to "system"', () => {
    const { result } = renderHook(() => useTheme());
    expect(result.current.theme).toBe("system");
  });

  it("ignores invalid stored values", () => {
    localStorage.setItem(THEME_STORAGE_KEY, "sepia");
    const { result } = renderHook(() => useTheme());
    expect(result.current.theme).toBe("system");
  });

  it("persists and broadcasts changes", () => {
    let broadcasts = 0;
    const onChange = () => {
      broadcasts += 1;
    };
    window.addEventListener(THEME_CHANGE_EVENT, onChange);

    const { result } = renderHook(() => useTheme());
    act(() => result.current.setTheme("dark"));

    expect(result.current.theme).toBe("dark");
    expect(localStorage.getItem(THEME_STORAGE_KEY)).toBe("dark");
    expect(broadcasts).toBe(1);

    window.removeEventListener(THEME_CHANGE_EVENT, onChange);
  });
});
