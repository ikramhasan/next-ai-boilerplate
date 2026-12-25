import { rssFeed } from "@/lib/site/indexes";

export function GET(): Response {
  return new Response(rssFeed(), {
    headers: { "Content-Type": "application/rss+xml; charset=utf-8" },
  });
}
