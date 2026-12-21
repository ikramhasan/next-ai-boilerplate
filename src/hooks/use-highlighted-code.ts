import * as React from "react";

import {
  type Highlighter,
  loadHighlighter,
  peekHighlighter,
} from "@/lib/highlighter";

/**
 * The highlighter for `language`: at once when it is already loaded (no
 * plain first render), else after it loads. Null for a language that is
 * not listed, and while loading.
 */
function useHighlighter(language: string): Highlighter | null {
  const now = peekHighlighter(language);
  const [loaded, setLoaded] = React.useState<{
    language: string;
    highlighter: Highlighter | null;
  } | null>(null);

  React.useEffect(() => {
    if (now !== undefined) {
      return;
    }
    let cancelled = false;

    loadHighlighter(language)
      .then((next) => {
        if (!cancelled) {
          setLoaded({ language, highlighter: next });
        }
      })
      .catch(() => {});

    return () => {
      cancelled = true;
    };
  }, [language, now]);

  if (now !== undefined) {
    return now;
  }
  return loaded?.language === language ? loaded.highlighter : null;
}

type GrammarState = Parameters<Highlighter["highlight"]>[1];

/**
 * One node per line of `value`, highlighted once the language has loaded.
 * Finished code is highlighted in one pass and cached by its text, so the
 * same block costs nothing the next time it mounts. Code that is still
 * streaming (`streaming`, an unclosed fence) is tokenized as it grows: only
 * the new complete lines, from the grammar state of the last one.
 */
export function useHighlightedCode(
  value: string,
  language: string,
  { streaming = false }: { streaming?: boolean } = {},
): readonly React.ReactNode[] {
  // A trailing newline would render as an extra empty line.
  const code = value.endsWith("\n") ? value.slice(0, -1) : value;
  const highlighter = useHighlighter(language);

  // The complete lines of streaming code, highlighted so far.
  const [done, setDone] = React.useState<{
    highlighter: Highlighter | null;
    text: string;
    lines: React.ReactNode[];
    state?: GrammarState;
  }>({ highlighter: null, text: "", lines: [] });

  if (!highlighter) {
    return code.split("\n");
  }
  if (!streaming) {
    return highlighter.lines(code);
  }

  let next = done;

  if (next.highlighter !== highlighter || !code.startsWith(next.text)) {
    next = { highlighter, text: "", lines: [] };
  }

  const end = code.lastIndexOf("\n") + 1;

  if (end > next.text.length) {
    const result = highlighter.highlight(
      code.slice(next.text.length, end - 1),
      next.state,
    );

    next = {
      highlighter,
      text: code.slice(0, end),
      lines: [...next.lines, ...result.lines],
      state: result.state,
    };
  }

  if (next !== done) {
    setDone(next);
  }

  // The last line is still being written, so it is tokenized on every render.
  const tail = code.slice(end);
  return [...next.lines, highlighter.highlight(tail, next.state).lines[0]];
}
