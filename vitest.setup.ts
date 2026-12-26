import { afterEach } from "vitest";

// Only tests that opt into `// @vitest-environment jsdom` have a DOM. The
// rest (nine files in ten) must not pay for loading React DOM and Testing
// Library, which this file would otherwise do once per test file.
if (typeof document !== "undefined") {
  await import("@testing-library/jest-dom/vitest");
  const { cleanup } = await import("@testing-library/react");
  afterEach(() => {
    cleanup();
    localStorage.clear();
    document.documentElement.className = "";
    document.documentElement.removeAttribute("style");
  });
}
