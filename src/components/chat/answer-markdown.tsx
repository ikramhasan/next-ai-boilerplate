"use client";

import { DownloadIcon } from "lucide-react";
import { type ComponentProps, use } from "react";
import {
  type Components,
  defaultUrlTransform,
  type ExtraProps,
  type StreamdownProps,
} from "streamdown";
import {
  Markdown,
  MarkdownLink,
  MarkdownParagraph,
} from "@/components/ui/markdown";
import {
  MessageAttachmentFile,
  MessageAttachmentFiles,
} from "@/components/ui/message-attachment";
import {
  attachmentIdFromUrl,
  sharedAttachmentFromUrl,
} from "@/lib/attachments/url";
import { useChatAudience } from "./chat-audience";
import { AttachmentSourceContext } from "./message-parts";

/*
 * An answer's text. Files the model saved (`saveFile`) are ordinary Markdown
 * in it: an image is `![…](/api/attachments/<id>)`, drawn by Streamdown;
 * another file is a link to the same route, shown as a download chip when it
 * stands on a line of its own and as a plain download link in a sentence.
 *
 * A view of someone else's chat loads both from its own route
 * (`AttachmentSourceProvider`). A shared chat's viewers get images only: a
 * file is its name.
 */

type Node = NonNullable<ExtraProps["node"]>;

/** One of our files, by the address the model wrote. */
function isFileUrl(href: unknown): href is string {
  return (
    typeof href === "string" &&
    (attachmentIdFromUrl(href) !== null ||
      sharedAttachmentFromUrl(href) !== null)
  );
}

/** A paragraph of nothing but links to files. */
function isFileList(node: Node | undefined): boolean {
  let files = 0;
  for (const child of node?.children ?? []) {
    if (child.type === "text" && child.value.trim() === "") {
      continue;
    }
    if (child.type !== "element") {
      return false;
    }
    if (child.tagName === "br") {
      continue;
    }
    if (child.tagName !== "a" || !isFileUrl(child.properties.href)) {
      return false;
    }
    files++;
  }
  return files > 0;
}

function textOf(node: Node): string {
  return node.children
    .map((child) => {
      if (child.type === "text") {
        return child.value;
      }
      return child.type === "element" ? textOf(child) : "";
    })
    .join("");
}

/** Where the reader downloads a file from; undefined when they may not. */
function useFileHref() {
  const source = use(AttachmentSourceContext);
  return (href: string) => {
    const id = attachmentIdFromUrl(href);
    return id ? (source?.(id) ?? href) : undefined;
  };
}

function AnswerParagraph({ node, ...props }: ComponentProps<"p"> & ExtraProps) {
  const hrefOf = useFileHref();
  if (!(node && isFileList(node))) {
    return <MarkdownParagraph node={node} {...props} />;
  }
  return (
    <MessageAttachmentFiles className="my-4">
      {node.children.map((child, index) => {
        if (child.type !== "element" || child.tagName !== "a") {
          return null;
        }
        const name = textOf(child);
        const href = hrefOf(String(child.properties.href));
        return (
          <MessageAttachmentFile
            // The links of one paragraph never reorder.
            // biome-ignore lint/suspicious/noArrayIndexKey: positional
            key={index}
            name={name}
            href={href}
            download={href ? name : undefined}
            // Not a text link: undo the answer's link style.
            className="no-underline!"
            trailing={
              href ? (
                <DownloadIcon
                  aria-hidden="true"
                  className="ms-1 size-4 shrink-0 text-muted-foreground"
                />
              ) : null
            }
          />
        );
      })}
    </MessageAttachmentFiles>
  );
}

function AnswerLink({ href, ...props }: ComponentProps<"a"> & ExtraProps) {
  const hrefOf = useFileHref();
  if (!isFileUrl(href)) {
    return <MarkdownLink href={href} {...props} />;
  }
  const own = hrefOf(href);
  return own ? (
    <MarkdownLink href={own} download {...props} />
  ) : (
    <span>{props.children}</span>
  );
}

const NO_CONTROLS = { image: { download: false } } as const;

const components: Components = { a: AnswerLink, p: AnswerParagraph };

export function AnswerMarkdown(props: ComponentProps<typeof Markdown>) {
  const source = use(AttachmentSourceContext);
  const audience = useChatAudience();
  const urlTransform: StreamdownProps["urlTransform"] = (url, key, node) => {
    const id = key === "src" ? attachmentIdFromUrl(url) : null;
    return id && source ? source(id) : defaultUrlTransform(url, key, node);
  };
  return (
    <Markdown
      components={components}
      urlTransform={urlTransform}
      // A share's viewers get no controls beyond Copy and Sources.
      controls={audience === "shared" ? NO_CONTROLS : undefined}
      {...props}
    />
  );
}
