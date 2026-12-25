import GithubSlugger from "github-slugger";
import type {
  Blockquote,
  Paragraph,
  PhrasingContent,
  RootContent,
} from "mdast";
import remarkGfm from "remark-gfm";
import remarkMdx from "remark-mdx";
import remarkParse from "remark-parse";
import remarkStringify from "remark-stringify";
import { unified } from "unified";
import { siteConfig } from "@/config/site";

/*
 * An article's MDX as plain Markdown, for readers that are not browsers
 * (agents, llms-full.txt, search), with the headings of its contents list.
 *
 * Every component an article may use has a Markdown form here, and anything
 * unknown throws: an article never reaches agents with a piece missing.
 */

export interface Heading {
  id: string;
  text: string;
  depth: 2 | 3;
}

export interface ArticleText {
  markdown: string;
  headings: Heading[];
  /** Minutes, at 230 words a minute, code included. */
  readingMinutes: number;
}

type Jsx = Extract<
  RootContent,
  { type: "mdxJsxFlowElement" | "mdxJsxTextElement" }
>;

function attribute(node: Jsx, name: string): string | undefined {
  for (const entry of node.attributes) {
    if (entry.type === "mdxJsxAttribute" && entry.name === name) {
      return typeof entry.value === "string" ? entry.value : undefined;
    }
  }
  return undefined;
}

function text(value: string): PhrasingContent {
  return { type: "text", value };
}

function strong(value: string): Paragraph {
  return {
    type: "paragraph",
    children: [{ type: "strong", children: [text(value)] }],
  };
}

const CALLOUT_LABELS: Record<string, string> = {
  note: "Note",
  tip: "Tip",
  warning: "Warning",
};

/** `{siteConfig.company.name}` → its value; a comment → nothing. */
function expressionValue(source: string): string {
  if (/^\s*\/\*[\s\S]*\*\/\s*$/.test(source)) {
    return "";
  }
  const path = /^siteConfig((?:\.\w+)+)$/.exec(source.trim())?.[1];
  let value: unknown = siteConfig;
  for (const key of path?.slice(1).split(".") ?? []) {
    value = (value as Record<string, unknown> | undefined)?.[key];
  }
  if (!path || typeof value !== "string") {
    throw new Error(`No Markdown form for the expression {${source}}`);
  }
  return value;
}

function componentToMarkdown(node: Jsx): RootContent[] {
  const children = plain(node.children as RootContent[]);
  switch (node.name) {
    case "Callout": {
      const label =
        attribute(node, "title") ??
        CALLOUT_LABELS[attribute(node, "type") ?? "note"] ??
        "Note";
      return [
        {
          type: "blockquote",
          children: [strong(label), ...children] as Blockquote["children"],
        },
      ];
    }
    case "Figure": {
      const caption = attribute(node, "caption");
      return [
        {
          type: "paragraph",
          children: [
            {
              type: "emphasis",
              children: [
                text(
                  `Image: ${attribute(node, "alt") ?? ""}${caption ? ` (${caption})` : ""}`,
                ),
              ],
            },
          ],
        },
      ];
    }
    case "Details":
      return [strong(attribute(node, "summary") ?? ""), ...children];
    case "Steps":
      return children;
    case "br":
      return [{ type: "break" }];
    // Inline HTML with no Markdown of its own: its text.
    case "kbd":
    case "sub":
    case "sup":
    case "mark":
    case "abbr":
      return children;
    default:
      throw new Error(`No Markdown form for <${node.name}>`);
  }
}

function plain(nodes: RootContent[]): RootContent[] {
  return nodes.flatMap((node): RootContent[] => {
    switch (node.type) {
      case "mdxjsEsm":
        return [];
      case "mdxFlowExpression":
      case "mdxTextExpression": {
        const value = expressionValue(node.value);
        return value ? [text(value) as RootContent] : [];
      }
      case "mdxJsxFlowElement":
      case "mdxJsxTextElement":
        return componentToMarkdown(node);
      default:
        if ("children" in node) {
          node.children = plain(
            node.children as RootContent[],
          ) as typeof node.children;
        }
        return [node];
    }
  });
}

function textOf(node: RootContent): string {
  if ("value" in node) {
    return node.value;
  }
  return "children" in node
    ? (node.children as RootContent[]).map(textOf).join("")
    : "";
}

/** The ids `src/content/rehype-article.mts` gives the same headings. */
function headingIds(nodes: RootContent[]): Heading[] {
  const slugger = new GithubSlugger();
  const found: Heading[] = [];
  const visit = (node: RootContent): void => {
    if (node.type === "heading" && node.depth >= 2 && node.depth <= 4) {
      const label = textOf(node);
      const id = slugger.slug(label);
      if (node.depth === 2 || node.depth === 3) {
        found.push({ id, text: label, depth: node.depth });
      }
      return;
    }
    if ("children" in node) {
      for (const child of node.children as RootContent[]) {
        visit(child);
      }
    }
  };
  for (const node of nodes) {
    visit(node);
  }
  return found;
}

export function mdxToMarkdown(source: string): ArticleText {
  const tree = unified()
    .use(remarkParse)
    .use(remarkGfm)
    .use(remarkMdx)
    .parse(source);
  tree.children = plain(tree.children);
  const markdown = unified()
    .use(remarkGfm)
    .use(remarkStringify, { bullet: "-", rule: "-" })
    .stringify(tree)
    .trim();
  return {
    markdown,
    headings: headingIds(tree.children),
    readingMinutes: Math.max(1, Math.round(markdown.split(/\s+/).length / 230)),
  };
}
