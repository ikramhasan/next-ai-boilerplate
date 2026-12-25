import { documentMarkdown } from "@/lib/site/documents";
import { isPublicPath, PUBLIC_PATHS } from "@/lib/site/paths";
import { textResponse } from "@/lib/site/responses";
import { siteUrl } from "@/lib/site/urls";

/*
 * Every public page as Markdown, made at build time. Readers never see this
 * address: the proxy serves it at `<page>.md`, and at the page itself for
 * `Accept: text/markdown`. Search engines keep to the HTML page (canonical).
 */

export function generateStaticParams() {
  return PUBLIC_PATHS.map((path) => ({
    path: path === "/" ? [] : path.slice(1).split("/"),
  }));
}

export async function GET(
  _request: Request,
  { params }: RouteContext<"/api/markdown/[[...path]]">,
): Promise<Response> {
  const path = `/${((await params).path ?? []).join("/")}`;
  if (!isPublicPath(path)) {
    return textResponse(
      "# Not found\n",
      "text/markdown",
      { "Cache-Control": "no-store" },
      404,
    );
  }
  return textResponse(documentMarkdown(path), "text/markdown", {
    Link: `<${siteUrl(path)}>; rel="canonical"`,
  });
}
