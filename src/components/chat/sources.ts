import type {
  ReadWebPageOutput,
  SearchWebOutput,
} from "@/lib/ai/tools/schemas";
import {
  parseWebUrl,
  siteOf,
  urlKey,
  urlKeysIn,
} from "@/lib/ai/tools/web-urls";

/*
 * The sources of an answer: every page its web tools found (search results)
 * or read, once each, as the answer shows them. Pure, for tests.
 *
 * Order: pages the answer links to, in the order it cites them; then pages
 * the model read; then the other results, as the searches ranked them.
 */

export interface MessageSource {
  /** Same page, same key (`urlKey`). */
  key: string;
  url: string;
  title: string;
  /** The site's name ("Example Docs"), or its host. */
  site: string;
  /** The host, for the preview ("docs.example.com"). */
  domain: string;
  snippet?: string;
  /** The model read the page, not just its search result. */
  read: boolean;
  /** The answer links to it. */
  cited: boolean;
}

interface PartLike {
  type: string;
  state?: string;
  output?: unknown;
  text?: string;
}

function done(part: PartLike, tool: string): boolean {
  return part.type === `tool-${tool}` && part.state === "output-available";
}

/**
 * The first letter or digit of a source's name, for its badge; the
 * domain's when the name has none (an emoji, punctuation).
 */
export function initialOf(source: { site: string; domain: string }): string {
  for (const name of [source.site, source.domain]) {
    const letter = Array.from(name.replace(/^www\./, "")).find((char) =>
      /[\p{L}\p{N}]/u.test(char),
    );
    if (letter) {
      return letter.toUpperCase();
    }
  }
  return "?";
}

/** A page one tool part found or read, as the part's output gives it. */
interface Found {
  url: string;
  title: string;
  site: string;
  snippet?: string;
  read: boolean;
}

function text(value: unknown): string {
  return typeof value === "string" ? value : "";
}

/** What one part found (nothing for other parts or unfinished calls). */
function foundIn(part: PartLike): Found[] {
  if (done(part, "searchWeb")) {
    const results = (part.output as Partial<SearchWebOutput> | undefined)
      ?.results;
    return (Array.isArray(results) ? results : []).map((result) => ({
      url: text(result?.url),
      title: text(result?.title),
      site: text(result?.site),
      snippet: text(result?.snippet),
      read: false,
    }));
  }
  if (done(part, "readWebPage")) {
    const page = part.output as Partial<ReadWebPageOutput> | undefined;
    return [
      {
        url: text(page?.url),
        title: text(page?.title),
        site: text(page?.site),
        snippet: text(page?.description),
        read: true,
      },
    ];
  }
  return [];
}

function add(byKey: Map<string, MessageSource>, found: Found) {
  // The output came over the wire: only http(s) pages become links.
  const url = parseWebUrl(found.url);
  const key = url ? urlKey(url.href) : null;
  if (!(url && key)) {
    return;
  }
  const known = byKey.get(key);
  if (known) {
    known.read ||= found.read;
    known.snippet ||= found.snippet;
    return;
  }
  byKey.set(key, {
    key,
    url: url.href,
    title: found.title || siteOf(url.href),
    site: found.site || siteOf(url.href),
    domain: siteOf(url.href),
    ...(found.snippet ? { snippet: found.snippet } : {}),
    read: found.read,
    cited: false,
  });
}

export function sourcesOf(parts: readonly PartLike[]): MessageSource[] {
  const byKey = new Map<string, MessageSource>();
  for (const found of parts.flatMap(foundIn)) {
    add(byKey, found);
  }
  // Citations, in the order the answer makes them.
  const answer = parts
    .map((part) => (part.type === "text" ? text(part.text) : ""))
    .join("\n");
  const citedOrder = [...urlKeysIn(answer)];
  const rank = (source: MessageSource) => {
    const cited = citedOrder.indexOf(source.key);
    if (cited !== -1) {
      return cited;
    }
    return citedOrder.length + (source.read ? 0 : 1);
  };
  const sources = [...byKey.values()];
  for (const source of sources) {
    source.cited = citedOrder.includes(source.key);
  }
  // A stable sort keeps the searches' ranking within each group.
  return sources.sort((a, b) => rank(a) - rank(b));
}
