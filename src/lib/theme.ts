const THEMES = ["light", "dark", "system"] as const;
export type Theme = (typeof THEMES)[number];

export const THEME_STORAGE_KEY = "theme";
export const THEME_CHANGE_EVENT = "theme-change";

export function isTheme(value: unknown): value is Theme {
  return (
    typeof value === "string" && (THEMES as readonly string[]).includes(value)
  );
}

/**
 * Inlined into `<head>` by the root layout so the correct theme is applied
 * before first paint (no flash of the wrong theme, no hydration mismatch).
 *
 * It is the only code that touches the `dark` class on `<html>`: it re-applies
 * the theme when the OS preference changes, when another tab changes it
 * (`storage`), and when this tab calls `setTheme` (`THEME_CHANGE_EVENT`).
 *
 * See node_modules/next/dist/docs/app/guides/preventing-flash-before-hydration.md
 */
export const themeScript = `(() => {
  const key = ${JSON.stringify(THEME_STORAGE_KEY)};
  const media = window.matchMedia("(prefers-color-scheme: dark)");
  const apply = () => {
    let theme = null;
    try { theme = localStorage.getItem(key); } catch {}
    const dark = theme === "dark" || (theme !== "light" && media.matches);
    const root = document.documentElement;
    root.classList.toggle("dark", dark);
    root.style.colorScheme = dark ? "dark" : "light";
  };
  apply();
  media.addEventListener("change", apply);
  window.addEventListener("storage", (event) => {
    if (event.key === key) apply();
  });
  window.addEventListener(${JSON.stringify(THEME_CHANGE_EVENT)}, apply);
})();`;
