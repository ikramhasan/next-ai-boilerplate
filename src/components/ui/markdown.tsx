"use client";

import "katex/dist/katex.min.css";
import "streamdown/styles.css";

import { createMathPlugin, type MathPlugin } from "@streamdown/math";
import { cn } from "cn";
import { useTranslations } from "next-intl";
import type * as React from "react";
import { isValidElement } from "react";
import {
  Block,
  type BlockProps,
  type Components,
  type ExtraProps,
  Streamdown,
  type StreamdownProps,
  useIsCodeFenceIncomplete,
} from "streamdown";
import type { Plugin } from "unified";
import {
  CodeBlock,
  CodeBlockActions,
  CodeBlockContent,
  CodeBlockCopyButton,
  CodeBlockHeader,
  CodeBlockLine,
  CodeBlockTitle,
} from "@/components/ui/code-block";
import { MermaidDiagram } from "@/components/ui/mermaid-diagram";
import { useHighlightedCode } from "@/hooks/use-highlighted-code";
import { isMarkdownTooCostly } from "@/lib/markdown-cost";
import { normalizeMathBlocks } from "@/lib/markdown-math";

// Markdown on Streamdown, set for reading: 16px text on 27px lines, 18px
// between blocks, headings of 24, 21 and 18px, tables with lines between
// rows only. The rhythm and its reasons are in the `markdown.tsx` block in
// `globals.css`. Inline code is 0.875em mono on `default` with a 4px radius;
// fenced code renders our CodeBlock (uppercase 12px language label, copy
// button) highlighted with Shiki.
//
// Streamdown splits the content into memoized blocks (only the block that
// changed re-renders while tokens stream), repairs unterminated markdown, and
// sanitizes raw HTML and URLs. Every element is overridden with a plain one so
// our typography (the `markdown.tsx` block in `globals.css`) applies
// instead of Streamdown's Tailwind defaults. Each block sits in its own
// `.markdown__block`; the wrappers add no spacing, the elements' margins
// collapse through them, and only the answer's own first and last element
// drop their outer margin (the `markdown.tsx` block in `globals.css`).
// Images are the exception: they are Streamdown's.
// `animated` fades new words in (`streamdown/styles.css`); `caret`
// shows a caret after the last block while `isAnimating`.
//
// Math is KaTeX: `$$…$$` (a block on lines of its own, inline otherwise),
// and LaTeX's `\(…\)` and `\[…\]`, which `normalizeMathBlocks`
// rewrites first. A single `$` is never math (`$5`). A ```mermaid fence
// becomes a diagram once its fence closes; until then, and if it is not a
// valid diagram, it is an ordinary code block.

// KaTeX's error colour: an expression it cannot read stays as its source.
const katex = createMathPlugin({ errorColor: "var(--muted-foreground)" });
// Its rehype step is `[plugin, options]`, and the options go to KaTeX as
// they are: cap user sizes (`\rule{500em}{500em}`), so an answer, shared
// ones included, cannot draw a box over the page.
const [rehypeKatex, katexOptions] = katex.rehypePlugin as [Plugin, object];
const math: MathPlugin = {
  ...katex,
  rehypePlugin: [rehypeKatex, { ...katexOptions, maxSize: 20 }],
};

function MarkdownCodeBlock({
  code,
  language,
}: {
  code: string;
  language: string;
}) {
  // An unclosed fence is still streaming: it is highlighted as it grows.
  const streaming = useIsCodeFenceIncomplete();
  const lines = useHighlightedCode(code, language, { streaming });

  return (
    <CodeBlock>
      <CodeBlockHeader>
        <CodeBlockTitle className="markdown__code-language uppercase">
          {language}
        </CodeBlockTitle>
        <CodeBlockActions>
          <CodeBlockCopyButton value={code.replace(/\n$/, "")} />
        </CodeBlockActions>
      </CodeBlockHeader>
      <CodeBlockContent>
        {lines.map((line, index) => (
          // Code lines are positional and never reorder.
          <CodeBlockLine key={index}>{line}</CodeBlockLine>
        ))}
      </CodeBlockContent>
    </CodeBlock>
  );
}

// A fence arrives as <pre><code class="language-x">text</code></pre>. Read
// the code element's props and render a CodeBlock in place of both.
function MarkdownPre({
  children,
  node: _node,
  ...props
}: React.ComponentProps<"pre"> & ExtraProps) {
  const child = Array.isArray(children) ? children[0] : children;

  if (
    isValidElement<{ className?: string; children?: React.ReactNode }>(child) &&
    typeof child.props.children === "string"
  ) {
    const language =
      /(?:^|\s)language-(\S+)/.exec(child.props.className ?? "")?.[1] ?? "";
    const block = (
      <MarkdownCodeBlock code={child.props.children} language={language} />
    );
    if (language === "mermaid") {
      return <MarkdownMermaid code={child.props.children} fallback={block} />;
    }
    return block;
  }

  return <pre {...props}>{children}</pre>;
}

// A diagram is drawn only once its fence has closed: a half-streamed one is
// rarely valid, and drawing it on every token would be wasted work.
function MarkdownMermaid({
  code,
  fallback,
}: {
  code: string;
  fallback: React.ReactElement;
}) {
  const incomplete = useIsCodeFenceIncomplete();
  if (incomplete) {
    return fallback;
  }
  return <MermaidDiagram code={code} fallback={fallback} />;
}

// Fenced code never reaches this (MarkdownPre replaces it), so every `code`
// rendered here is inline.
function MarkdownInlineCode({
  className,
  node: _node,
  ...props
}: React.ComponentProps<"code"> & ExtraProps) {
  return (
    <code
      data-slot="markdown-inline-code"
      className={cn("markdown__inline-code", className)}
      {...props}
    />
  );
}

// External links open in a new tab. While a link is still streaming,
// Streamdown gives it a placeholder href; render it without one.
function MarkdownLink({
  href,
  node: _node,
  ...props
}: React.ComponentProps<"a"> & ExtraProps) {
  if (!href || href === "streamdown:incomplete-link") {
    return <a data-incomplete={href ? true : undefined} {...props} />;
  }

  const external = /^https?:\/\//.test(href);

  return (
    <a
      href={href}
      target={external ? "_blank" : undefined}
      rel={external ? "noopener noreferrer" : undefined}
      {...props}
    />
  );
}

// Tables scroll sideways inside their own box instead of widening the
// message column (wide tables on a phone). The box is focusable so keyboard
// users can scroll it too.
function MarkdownTable({
  node: _node,
  ...props
}: React.ComponentProps<"table"> & ExtraProps) {
  const t = useTranslations("ui.markdown");
  return (
    <div
      data-slot="markdown-table"
      className="markdown__table"
      tabIndex={0}
      role="region"
      aria-label={t("table")}
    >
      <table {...props} />
    </div>
  );
}

// Plain elements without the `node` prop, so `globals.css` styles them.
function plain<T extends keyof React.JSX.IntrinsicElements>(Tag: T) {
  function Element({
    node: _node,
    ...props
  }: React.JSX.IntrinsicElements[T] & ExtraProps) {
    const Component = Tag as React.ElementType;
    return <Component {...props} />;
  }
  Element.displayName = `Markdown.${Tag}`;
  return Element;
}

type HastNode = NonNullable<ExtraProps["node"]>;

function holdsImage(node: HastNode): boolean {
  return node.children.some(
    (child) =>
      child.type === "element" &&
      (child.tagName === "img" || holdsImage(child)),
  );
}

// Images are Streamdown's own (a placeholder while their Markdown streams, a
// sentence when one fails, a download button). It draws them in a <div>, which
// a <p> cannot hold.
function MarkdownParagraph({
  node,
  ...props
}: React.ComponentProps<"p"> & ExtraProps) {
  return node && holdsImage(node) ? (
    <div
      data-slot="markdown-image"
      {...(props as React.ComponentProps<"div">)}
    />
  ) : (
    <p {...props} />
  );
}

const defaultComponents: Components = {
  a: MarkdownLink,
  blockquote: plain("blockquote"),
  code: MarkdownInlineCode,
  h1: plain("h1"),
  h2: plain("h2"),
  h3: plain("h3"),
  h4: plain("h4"),
  h5: plain("h5"),
  h6: plain("h6"),
  hr: plain("hr"),
  li: plain("li"),
  ol: plain("ol"),
  p: MarkdownParagraph,
  pre: MarkdownPre,
  strong: plain("strong"),
  sub: plain("sub"),
  sup: plain("sup"),
  table: MarkdownTable,
  tbody: plain("tbody"),
  td: plain("td"),
  th: plain("th"),
  thead: plain("thead"),
  tr: plain("tr"),
  ul: plain("ul"),
};

// Streamdown's memoized block, in a plain wrapper the margins collapse through.
function MarkdownBlock(props: BlockProps) {
  return (
    <div data-slot="markdown-block" className="markdown__block">
      <Block {...props} />
    </div>
  );
}

function Markdown({
  children,
  components,
  className,
  caret,
  isAnimating = false,
  ...props
}: Omit<
  StreamdownProps,
  | "BlockComponent"
  | "caret"
  | "children"
  | "codeBlockMaxHeight"
  | "codeBlockRawLanguages"
  | "icons"
  | "lineNumbers"
  | "linkSafety"
  | "mermaid"
  | "mode"
  | "parseMarkdownIntoBlocksFn"
  | "plugins"
  | "portal"
  | "prefix"
  | "shikiTheme"
  | "tableMaxHeight"
  | "translations"
> & {
  /** Markdown source. Pass the growing string while a response streams. */
  children: string;
  /** Element overrides, merged over the defaults. */
  components?: Components;
  /** Caret shown after the last block while `isAnimating`. */
  caret?: "block" | "circle";
}) {
  const t = useTranslations("ui.markdown");
  // Text written to stall the parser (which also runs on the server, for a
  // chat's first render) is shown as it is.
  if (isMarkdownTooCostly(children)) {
    return (
      <div
        data-slot="markdown"
        className={cn("markdown whitespace-pre-wrap break-words", className)}
      >
        {children}
      </div>
    );
  }
  return (
    <Streamdown
      data-slot="markdown"
      data-caret={isAnimating ? caret : undefined}
      // `space-y-0` replaces Streamdown's default block spacing.
      className={cn("markdown space-y-0", className)}
      components={
        components ? { ...defaultComponents, ...components } : defaultComponents
      }
      BlockComponent={MarkdownBlock}
      isAnimating={isAnimating}
      plugins={{ math }}
      translations={{
        imageNotAvailable: t("imageError"),
        downloadImage: t("downloadImage"),
      }}
      parseMarkdownIntoBlocksFn={normalizeMathBlocks}
      {...props}
    >
      {children}
    </Streamdown>
  );
}

export { Markdown, MarkdownLink, MarkdownParagraph };
