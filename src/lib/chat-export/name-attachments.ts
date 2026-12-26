import type { Nodes } from "mdast";
import { fromMarkdown } from "mdast-util-from-markdown";
import { attachmentIdFromUrl } from "@/lib/attachments/url";
import { isMarkdownTooCostly } from "@/lib/markdown-cost";

/**
 * Markdown with the files and images an answer shows (`saveFile`) named, not
 * linked: their addresses open only for the chat's owner, while signed in.
 * Everything else stays as written, and so does all of a text that would
 * hold up the server to parse. Pure.
 */
export function nameAttachments(markdown: string): string {
  if (
    !markdown.includes("/api/attachments/") ||
    isMarkdownTooCostly(markdown)
  ) {
    return markdown;
  }
  return named(fromMarkdown(markdown), markdown);
}

/** The node's source, with the files in it named. */
function named(node: Nodes, source: string): string {
  const start = node.position?.start.offset ?? 0;
  const end = node.position?.end.offset ?? 0;
  if (node.type === "image" && attachmentIdFromUrl(node.url)) {
    return node.alt ?? "";
  }
  const children = "children" in node ? (node.children as Nodes[]) : [];
  const own = node.type === "link" && attachmentIdFromUrl(node.url) !== null;
  let text = "";
  let at = node.type === "root" ? 0 : start;
  for (const child of children) {
    const from = child.position?.start.offset ?? at;
    // Of a link to a file only the label stays, not its brackets or address.
    text += own ? "" : source.slice(at, from);
    text += named(child, source);
    at = child.position?.end.offset ?? from;
  }
  if (own) {
    return text;
  }
  return text + source.slice(at, node.type === "root" ? source.length : end);
}
