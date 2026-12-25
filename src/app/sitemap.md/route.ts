import { sitemapMarkdown } from "@/lib/site/indexes";
import { textResponse } from "@/lib/site/responses";

export function GET(): Response {
  return textResponse(sitemapMarkdown(), "text/markdown");
}
