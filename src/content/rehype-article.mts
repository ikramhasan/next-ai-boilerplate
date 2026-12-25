import GithubSlugger from "github-slugger";
import type { Element, ElementContent, Root } from "hast";
import { codeToTokens, createCssVariablesTheme } from "shiki";

/*
 * What our MDX gets on top of Markdown, all at build time. Loaded by name
 * from next.config.ts, by Node itself: npm imports only, erasable types.
 *
 * - Headings get an id and link to themselves (`headingIds` in
 *   `src/lib/site/mdx-to-markdown.ts` makes the same ids for the contents).
 * - Code is highlighted into `tok-*` classes (`src/app/article.css` colours
 *   them from the design tokens), with a title and highlighted lines:
 *   ```ts title="src/env.ts" {2,5-7}
 * - Tables scroll sideways on their own on a narrow screen.
 */

const PREFIX = "--code-token-";
const theme = createCssVariablesTheme({
  name: "article",
  variablePrefix: "--code-",
  fontStyle: false,
});

function textOf(node: ElementContent): string {
  if (node.type === "text") {
    return node.value;
  }
  return node.type === "element" ? node.children.map(textOf).join("") : "";
}

function element(
  tagName: string,
  properties: Element["properties"],
  children: ElementContent[],
): Element {
  return { type: "element", tagName, properties, children };
}

/** `{2,5-7}` → 2, 5, 6, 7. */
function highlightedLines(meta: string): Set<number> {
  const lines = new Set<number>();
  for (const part of /\{([\d,\s-]+)\}/.exec(meta)?.[1]?.split(",") ?? []) {
    const [from = 0, to = from] = part.split("-").map(Number);
    for (let line = from; line <= to; line++) {
      lines.add(line);
    }
  }
  return lines;
}

async function codeBlock(pre: Element): Promise<Element> {
  const code = pre.children[0];
  if (code?.type !== "element") {
    return pre;
  }
  const className = code.properties.className;
  const language =
    (Array.isArray(className) ? className.map(String) : [])
      .find((name) => name.startsWith("language-"))
      ?.slice("language-".length) ?? "text";
  const meta = String((code.data as { meta?: string } | undefined)?.meta ?? "");
  const title = /title="([^"]*)"/.exec(meta)?.[1];
  const marked = highlightedLines(meta);
  const { tokens } = await codeToTokens(textOf(code).replace(/\n$/, ""), {
    lang: language as "ts",
    theme,
  });
  const lines = tokens.map((line, index) => {
    const spans = line.map((token): ElementContent => {
      const kind = token.color?.includes(PREFIX)
        ? token.color.slice(`var(${PREFIX}`.length, -1)
        : null;
      const text = { type: "text", value: token.content } as const;
      return kind
        ? element("span", { className: [`tok-${kind}`] }, [text])
        : text;
    });
    const isMarked = marked.has(index + 1);
    return element(
      "span",
      { className: isMarked ? ["line", "marked"] : ["line"] },
      [...spans, { type: "text", value: "\n" }],
    );
  });
  return element("figure", { className: ["code"] }, [
    ...(title
      ? [element("figcaption", {}, [{ type: "text", value: title }])]
      : []),
    element("pre", { tabIndex: 0 }, [element("code", {}, lines)]),
    {
      type: "mdxJsxFlowElement",
      name: "CopyCode",
      attributes: [],
      children: [],
    },
  ]);
}

function heading(node: Element, slugger: GithubSlugger): Element {
  const id = slugger.slug(textOf(node));
  return element(node.tagName, { ...node.properties, id }, [
    element("a", { href: `#${id}` }, node.children),
  ]);
}

async function transform(
  children: Root["children"],
  slugger: GithubSlugger,
): Promise<void> {
  for (const [index, node] of children.entries()) {
    if (node.type === "element" && node.tagName === "pre") {
      children[index] = await codeBlock(node);
    } else if (node.type === "element" && /^h[2-4]$/.test(node.tagName)) {
      // The footnotes' own heading has an id already.
      children[index] = node.properties.id ? node : heading(node, slugger);
    } else if (node.type === "element" && node.tagName === "table") {
      children[index] = element(
        "div",
        { className: ["table-scroll"], tabIndex: 0 },
        [node],
      );
    } else if ("children" in node) {
      await transform(node.children as Root["children"], slugger);
    }
  }
}

export default function rehypeArticle() {
  return (tree: Root) => transform(tree.children, new GithubSlugger());
}
