import { siteUrl } from "@/lib/site/urls";

/*
 * Everyone may crawl the public site, AI included: being read and quoted is
 * what it is for. To keep it out of model training, set `ai-train=no` and
 * give the training crawlers their own `Disallow: /` group; that does not
 * affect AI search. (A route, not `robots.ts`, which cannot write
 * `Content-Signal`, contentsignals.org.)
 *
 * Only the API is disallowed. Never name a page here to hide it: this file
 * is public.
 */
const AI_CRAWLERS = [
  // Search: what assistants quote from.
  "OAI-SearchBot",
  "Claude-SearchBot",
  "PerplexityBot",
  "Amzn-SearchBot",
  "DuckAssistBot",
  "Meta-WebIndexer",
  // Fetching a page for a user who asked.
  "ChatGPT-User",
  "Claude-User",
  "Perplexity-User",
  // Training.
  "GPTBot",
  "ClaudeBot",
  "Google-Extended",
  "Applebot-Extended",
  "CCBot",
  "Amazonbot",
  "Bytespider",
];

const RULES = `Content-Signal: search=yes, ai-input=yes, ai-train=yes
Allow: /
Disallow: /api/`;

export function GET(): Response {
  const body = `User-agent: *
${RULES}

${AI_CRAWLERS.map((name) => `User-agent: ${name}`).join("\n")}
${RULES}

Sitemap: ${siteUrl("/sitemap.xml")}
`;
  return new Response(body, {
    headers: { "Content-Type": "text/plain; charset=utf-8" },
  });
}
