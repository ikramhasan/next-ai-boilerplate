/*
 * Search over the public pages for agents (`/.well-known/search`): one
 * request instead of a crawl. The site is small, so every section is scored
 * on each query; no index to keep.
 */

export interface SearchSource {
  title: string;
  /** The page's Markdown address. */
  url: string;
  description: string;
  markdown: string;
}

export interface SearchResult {
  title: string;
  url: string;
  excerpt: string;
}

const MAX_QUERY_CHARS = 200;
const MAX_TERMS = 12;
const MAX_RESULTS = 5;
const MAX_EXCERPT_CHARS = 600;
const STOP_WORDS = new Set(
  "a an and are as at be by can do does for from how i in is it my of on or that the this to was what when where which who why will with you your".split(
    " ",
  ),
);

function words(text: string): string[] {
  return text.toLowerCase().match(/[\p{L}\p{M}\p{N}]+/gu) ?? [];
}

function queryTerms(query: string): string[] {
  const all = [...new Set(words(query.slice(0, MAX_QUERY_CHARS)))];
  const useful = all.filter((word) => !STOP_WORDS.has(word));
  return (useful.length > 0 ? useful : all).slice(0, MAX_TERMS);
}

/** Per term: 1 for the first hit, a little for more, `weight` for where. */
function score(terms: string[], text: string, weight: number): number {
  const found = words(text);
  let total = 0;
  for (const term of terms) {
    // `crash` finds "crashes", `crashes` finds "crash".
    const hits = found.filter(
      (word) =>
        word === term ||
        (term.length > 3 && word.startsWith(term)) ||
        (word.length > 3 && term.startsWith(word)),
    ).length;
    total += hits > 0 ? weight * (1 + Math.log(hits)) : 0;
  }
  return total;
}

function excerptOf(section: string): string {
  if (section.length <= MAX_EXCERPT_CHARS) {
    return section;
  }
  const cut = section.slice(0, MAX_EXCERPT_CHARS);
  return `${cut.slice(0, Math.max(cut.lastIndexOf(" "), 1))} …`;
}

export function searchSite(
  sources: readonly SearchSource[],
  query: string,
): SearchResult[] {
  const terms = queryTerms(query);
  return sources
    .map((source) => {
      const sections = source.markdown.split(/\n(?=#{2,3} )/);
      const ranked = sections
        .map((section) => ({ section, score: score(terms, section, 1) }))
        .sort((a, b) => b.score - a.score);
      const best = ranked[0];
      const total =
        score(terms, source.title, 4) +
        score(terms, source.description, 2) +
        (best?.score ?? 0);
      return {
        total,
        result: {
          title: source.title,
          url: source.url,
          excerpt:
            best && best.score > 0
              ? excerptOf(best.section.trim())
              : source.description,
        },
      };
    })
    .filter(({ total }) => total > 0)
    .sort((a, b) => b.total - a.total)
    .slice(0, MAX_RESULTS)
    .map(({ result }) => result);
}
