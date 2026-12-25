// @vitest-environment jsdom
import { renderHook, waitFor } from "@testing-library/react";
import type { ReactNode } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { loadHighlighter } from "@/lib/highlighter";
import { useHighlightedCode } from "./use-highlighted-code";

/*
 * Highlighting: plain text until the language has loaded, highlighted in
 * the first render after that, the same lines for code seen before, and
 * streaming code tokenized as it grows to the same result as in one piece.
 */

const CODE = `type User = { name: string };

/* A comment
   over two lines */
export function greet(user: User): string {
  return \`Hello, \${user.name}\`;
}
`;

function markup(lines: readonly ReactNode[]): string[] {
  return lines.map((line) => renderToStaticMarkup(line));
}

describe("useHighlightedCode", () => {
  it("shows plain lines until the language loads, then highlights", async () => {
    const { result } = renderHook(() => useHighlightedCode(CODE, "ts"));
    expect(result.current).toEqual(CODE.slice(0, -1).split("\n"));
    // The load itself, however long a busy machine takes over it.
    await loadHighlighter("ts");
    // The first highlighting compiles the grammar: over a second on one.
    await waitFor(() => expect(typeof result.current[0]).not.toBe("string"), {
      timeout: 15_000,
    });
  }, 30_000);

  it("highlights in the first render once loaded, and reuses the lines", async () => {
    await loadHighlighter("python");
    const code = "def add(a, b):\n    return a + b\n";
    let renders = 0;
    const first = renderHook(() => {
      renders += 1;
      return useHighlightedCode(code, "python");
    });
    expect(renders).toBe(1);
    expect(typeof first.result.current[0]).not.toBe("string");
    // Another block with the same code, mounted later: the same lines.
    const second = renderHook(() => useHighlightedCode(code, "python"));
    expect(second.result.current).toBe(first.result.current);
  });

  it("gives streaming code, grown chunk by chunk, the lines of the whole", async () => {
    await loadHighlighter("typescript");
    const whole = renderHook(() => useHighlightedCode(CODE, "typescript"));
    const streamed = renderHook(
      ({ code }) => useHighlightedCode(code, "typescript", { streaming: true }),
      { initialProps: { code: "" } },
    );
    for (let end = 1; end <= CODE.length; end += 7) {
      streamed.rerender({ code: CODE.slice(0, end) });
    }
    streamed.rerender({ code: CODE });
    expect(markup(streamed.result.current)).toEqual(
      markup(whole.result.current),
    );
  });

  it("leaves an unknown language plain", () => {
    const { result } = renderHook(() =>
      useHighlightedCode("SELECT 1;\n", "cobol"),
    );
    expect(result.current).toEqual(["SELECT 1;"]);
  });
});
