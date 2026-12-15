"use client";

import "streamdown/styles.css";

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
} from "streamdown";
import {
  CodeBlock,
  CodeBlockActions,
  CodeBlockContent,
  CodeBlockCopyButton,
  CodeBlockHeader,
  CodeBlockLine,
  CodeBlockTitle,
} from "@/components/ui/code-block";
import { useHighlightedCode } from "@/hooks/use-highlighted-code";

// HeroUI Pro Markdown on Streamdown: 14px relaxed (22.75px) foreground text.
// Headings are semibold with 24px (h1 20/28, h2 18/28) or 20px (h3-h6
// 14/20) above and 8px below; paragraphs and lists are 12px apart, list
// items 4px (8px in loose lists), with outside markers so wrapped lines hang
// (bullets in muted at 40%). Code blocks, tables and blockquotes take 16px
// around them, a rule 24px. Blockquotes have a 2px border, a 16px indent,
// and muted italic text; tables are full-width with 1px borders, 12px/8px
// cells, and a `surface-secondary` medium header. Inline code is 0.875em
// mono on `default` with a 4px radius; fenced code renders our CodeBlock
// (uppercase 12px language label, copy button) highlighted with Shiki.
//
// Streamdown splits the content into memoized blocks (only the block that
// changed re-renders while tokens stream), repairs unterminated markdown, and
// sanitizes raw HTML and URLs. Every element is overridden with a plain one so
// HeroUI's typography (the `markdown.tsx` block in `globals.css`) applies
// instead of Streamdown's Tailwind defaults. Each block sits in its own
// `.markdown__block`; the wrappers add no spacing, the elements' margins
// collapse through them, and only the answer's own first and last element
// drop their outer margin (the `markdown.tsx` block in `globals.css`).
// `animated` fades new words in (`streamdown/styles.css`); `caret`
// shows a caret after the last block while `isAnimating`.

function MarkdownCodeBlock({
  code,
  language,
}: {
  code: string;
  language: string;
}) {
  const lines = useHighlightedCode(code, language);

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
    return (
      <MarkdownCodeBlock code={child.props.children} language={language} />
    );
  }

  return <pre {...props}>{children}</pre>;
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
  img: plain("img"),
  li: plain("li"),
  ol: plain("ol"),
  p: plain("p"),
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
  | "controls"
  | "icons"
  | "lineNumbers"
  | "linkSafety"
  | "mermaid"
  | "mode"
  | "portal"
  | "prefix"
  | "shikiTheme"
  | "tableMaxHeight"
  | "translations"
> & {
  /** Markdown source. Pass the growing string while a response streams. */
  children: string;
  /** Element overrides, merged over the HeroUI defaults. */
  components?: Components;
  /** Caret shown after the last block while `isAnimating`. */
  caret?: "block" | "circle";
}) {
  return (
    <Streamdown
      data-slot="markdown"
      data-caret={isAnimating ? caret : undefined}
      // `space-y-0` replaces Streamdown's default block spacing.
      className={cn("markdown space-y-0", className)}
      components={{ ...defaultComponents, ...components }}
      BlockComponent={MarkdownBlock}
      isAnimating={isAnimating}
      {...props}
    >
      {children}
    </Streamdown>
  );
}

export { Markdown };
