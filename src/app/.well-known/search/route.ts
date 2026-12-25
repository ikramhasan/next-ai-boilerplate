import type { NextRequest } from "next/server";
import { documentBody, publicDocuments } from "@/lib/site/documents";
import { markdownPath } from "@/lib/site/paths";
import { textResponse } from "@/lib/site/responses";
import { searchSite } from "@/lib/site/search";
import { siteUrl } from "@/lib/site/urls";

/*
 * Search for Agents: `GET /.well-known/search?q=…` answers with the best
 * matching pages as Markdown. Public pages only, and nothing is stored.
 */

export function GET(request: NextRequest): Response {
  const query = request.nextUrl.searchParams.get("q")?.trim() ?? "";
  if (!query) {
    return textResponse(
      `# Search\n\nAdd a query: ${siteUrl("/.well-known/search")}?q={query}\n`,
      "text/markdown",
      { "Cache-Control": "no-store" },
      400,
    );
  }
  const sources = publicDocuments().map(({ path, title, description }) => ({
    title,
    description,
    url: siteUrl(markdownPath(path)),
    markdown: documentBody(path),
  }));
  const results = searchSite(sources, query);
  const body =
    results.length > 0
      ? results
          .map(
            ({ title, url, excerpt }) => `## [${title}](${url})\n\n${excerpt}`,
          )
          .join("\n\n")
      : `Nothing matched. Every page: ${siteUrl("/sitemap.md")}`;
  return textResponse(`# Search results\n\n${body}\n`, "text/markdown", {
    "Accept-Query": '"text/plain"',
    "Cache-Control": "public, max-age=300",
  });
}
