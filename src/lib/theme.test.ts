// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import {
  isTheme,
  THEME_CHANGE_EVENT,
  THEME_STORAGE_KEY,
  themeScript,
} from "./theme";

function mockPrefersDark(matches: boolean) {
  vi.stubGlobal(
    "matchMedia",
    vi.fn((query: string) => ({
      matches,
      media: query,
      addEventListener: vi.fn(),
      removeEventListener: vi.fn(),
    })),
  );
}

function runThemeScript() {
  // Same code the root layout inlines into <head>.
  new Function(themeScript)();
}

const root = () => document.documentElement;

describe("isTheme", () => {
  it.each(["light", "dark", "system"])("accepts %s", (value) => {
    expect(isTheme(value)).toBe(true);
  });

  it.each([null, undefined, "", "blue", 1])("rejects %s", (value) => {
    expect(isTheme(value)).toBe(false);
  });
});

describe("themeScript", () => {
  const listeners: [string, EventListenerOrEventListenerObject][] = [];

  beforeEach(() => {
    const add = window.addEventListener.bind(window);
    vi.spyOn(window, "addEventListener").mockImplementation(
      (type: string, listener: EventListenerOrEventListenerObject) => {
        listeners.push([type, listener]);
        add(type, listener);
      },
    );
  });

  afterEach(() => {
    for (const [type, listener] of listeners.splice(0)) {
      window.removeEventListener(type, listener);
    }
  });

  it("follows the OS preference when nothing is stored", () => {
    mockPrefersDark(true);
    runThemeScript();
    expect(root()).toHaveClass("dark");
    expect(root().style.colorScheme).toBe("dark");
  });

  it("lets a stored preference override the OS", () => {
    mockPrefersDark(true);
    localStorage.setItem(THEME_STORAGE_KEY, "light");
    runThemeScript();
    expect(root()).not.toHaveClass("dark");
    expect(root().style.colorScheme).toBe("light");
  });

  it("re-applies when the theme changes in this tab", () => {
    mockPrefersDark(false);
    runThemeScript();
    expect(root()).not.toHaveClass("dark");

    localStorage.setItem(THEME_STORAGE_KEY, "dark");
    window.dispatchEvent(new Event(THEME_CHANGE_EVENT));
    expect(root()).toHaveClass("dark");
  });
});
