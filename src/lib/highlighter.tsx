import * as React from "react";
import type { GrammarState, HighlighterCore } from "shiki/core";

// Add the languages you need. Each one loads the first time it is used.
const languages = {
  bash: () => import("shiki/langs/shellscript.mjs"),
  css: () => import("shiki/langs/css.mjs"),
  diff: () => import("shiki/langs/diff.mjs"),
  html: () => import("shiki/langs/html.mjs"),
  javascript: () => import("shiki/langs/javascript.mjs"),
  json: () => import("shiki/langs/json.mjs"),
  jsx: () => import("shiki/langs/jsx.mjs"),
  markdown: () => import("shiki/langs/markdown.mjs"),
  python: () => import("shiki/langs/python.mjs"),
  sql: () => import("shiki/langs/sql.mjs"),
  tsx: () => import("shiki/langs/tsx.mjs"),
  typescript: () => import("shiki/langs/typescript.mjs"),
  yaml: () => import("shiki/langs/yaml.mjs"),
};

const aliases: Record<string, keyof typeof languages> = {
  js: "javascript",
  md: "markdown",
  py: "python",
  sh: "bash",
  shell: "bash",
  shellscript: "bash",
  ts: "typescript",
  yml: "yaml",
  zsh: "bash",
};

let highlighter: Promise<HighlighterCore> | undefined;
/** The highlighter once it has loaded, for code rendered after that. */
let ready: HighlighterCore | undefined;

// Shiki is imported on first use rather than at the top of the module: it's
// ESM-only, so a static import turns every module that reaches this file into
// an async module on the server, and synchronous importers (client components
// during SSR) would read its exports before they exist. It also keeps Shiki
// out of the initial client bundle.
async function createHighlighter() {
  const [{ createHighlighterCore }, { createJavaScriptRegexEngine }] =
    await Promise.all([
      import("shiki/core"),
      import("shiki/engine/javascript"),
    ]);

  return createHighlighterCore({
    themes: [
      import("shiki/themes/github-light.mjs"),
      import("shiki/themes/github-dark.mjs"),
    ],
    langs: [],
    engine: createJavaScriptRegexEngine({ forgiving: true }),
  });
}

function getHighlighter() {
  highlighter ??= createHighlighter().then((loaded) => {
    ready = loaded;
    return loaded;
  });

  return highlighter;
}

function getLanguage(language: string) {
  const name = language.toLowerCase();

  if (name === "ansi") {
    return name;
  }

  if (name in languages) {
    return name as keyof typeof languages;
  }

  return aliases[name] ?? null;
}

type Language = NonNullable<ReturnType<typeof getLanguage>>;

export type Highlighter = ReturnType<typeof highlighterFor>;

// Highlighted code, by language and text: a block seen before (a chat
// opened again, an answer scrolled back into a list that remounted) costs
// nothing. Bounded by entries and by the code they hold; the least
// recently used go first. The lines are React elements, which can be
// rendered again anywhere.
const MAX_CACHED_BLOCKS = 500;
const MAX_CACHED_CHARS = 500_000;
const cache = new Map<string, { lines: React.ReactNode[]; size: number }>();
let cachedChars = 0;

function remember(key: string, lines: React.ReactNode[], size: number) {
  cache.set(key, { lines, size });
  cachedChars += size;
  for (const [oldest, entry] of cache) {
    if (cache.size <= MAX_CACHED_BLOCKS && cachedChars <= MAX_CACHED_CHARS) {
      break;
    }
    cache.delete(oldest);
    cachedChars -= entry.size;
  }
}

/**
 * How long one line may take before the rest of it stays plain. Shiki's own
 * 500 ms is too short for a language's first line on a slow device, and the
 * half-colored line would then be kept in the cache.
 */
const LINE_TIME_LIMIT_MS = 2000;

function highlighterFor(shiki: HighlighterCore, lang: Language) {
  // Returns one React node per line, and the grammar state after the last
  // line. Pass that state back to continue where the code left off.
  function highlight(code: string, state?: GrammarState) {
    const tokenize = (text: string) =>
      shiki.codeToTokens(text, {
        lang,
        themes: { light: "github-light", dark: "github-dark" },
        defaultColor: false,
        tokenizeTimeLimit: LINE_TIME_LIMIT_MS,
        grammarState: state,
      }).tokens;

    // ANSI has no grammar state, so each line is tokenized on its own and
    // gets the same colors whether it arrives in one piece or streams.
    const tokens =
      lang === "ansi"
        ? code.split("\n").flatMap((line) => tokenize(line))
        : tokenize(code);

    return {
      lines: tokens.map((line) =>
        line.map((token, index) => (
          <span
            key={index}
            style={token.htmlStyle as React.CSSProperties}
            className="text-(--shiki-light) dark:text-(--shiki-dark)"
          >
            {token.content}
          </span>
        )),
      ),
      state: shiki.getLastGrammarState(tokens),
    };
  }

  return {
    highlight,
    /**
     * All of `code`, one node per line, the same array every time for the
     * same code (from the cache when it was highlighted before).
     */
    lines(code: string): React.ReactNode[] {
      const key = `${lang}\n${code}`;
      const found = cache.get(key);
      if (found) {
        // Most recently used: to the end of the order.
        cache.delete(key);
        cache.set(key, found);
        return found.lines;
      }
      const { lines } = highlight(code);
      remember(key, lines, code.length);
      return lines;
    },
  };
}

// One highlighter object per language, so its identity is stable.
const highlighters = new Map<Language, Highlighter>();

function highlighterOf(shiki: HighlighterCore, lang: Language): Highlighter {
  let found = highlighters.get(lang);
  if (!found) {
    found = highlighterFor(shiki, lang);
    highlighters.set(lang, found);
  }
  return found;
}

/**
 * The highlighter for a language when it can highlight right now (Shiki
 * and the language loaded), null for a language that is not listed, and
 * undefined while it still has to load (`loadHighlighter`).
 */
export function peekHighlighter(
  language: string,
): Highlighter | null | undefined {
  const lang = getLanguage(language);
  if (!lang) {
    return null;
  }
  if (
    !ready ||
    (lang !== "ansi" && !ready.getLoadedLanguages().includes(lang))
  ) {
    return undefined;
  }
  return highlighterOf(ready, lang);
}

// Loads a language and returns a highlighter for it, or null for a language
// that is not listed.
export async function loadHighlighter(
  language: string,
): Promise<Highlighter | null> {
  const lang = getLanguage(language);

  if (!lang) {
    return null;
  }

  const shiki = await getHighlighter();

  if (lang !== "ansi" && !shiki.getLoadedLanguages().includes(lang)) {
    await shiki.loadLanguage(languages[lang]);
  }

  return highlighterOf(shiki, lang);
}

// Returns one React node per line, or null for a language that is not listed.
export async function highlightCode(code: string, language: string) {
  const highlighter = await loadHighlighter(language);

  return highlighter ? highlighter.highlight(code).lines : null;
}
