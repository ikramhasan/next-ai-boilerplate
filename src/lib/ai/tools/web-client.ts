import { localOnly, log } from "@/lib/log";
import "server-only";
import {
  APIConnectionError,
  AuthenticationError,
  BadRequestError,
  type FetchResult,
  InternalServerError,
  PaymentRequiredError,
  PermissionDeniedError,
  RateLimitError,
  RequestTimeoutError,
  type SearchResult,
  TinyFish,
  UnprocessableEntityError,
} from "@tiny-fish/sdk";
import { FatalError } from "workflow";
import { env } from "@/env";
import { WEB_TIMEOUTS } from "@/lib/ai/limits";
import { mockPage, mockSearch } from "@/lib/ai/mock/web-fixtures";
import type { ToolContext } from "./run-tool";
import {
  type ReadWebPageOutput,
  type SearchWebInput,
  type SearchWebOutput,
  WEB_LIMITS,
  type WebResult,
} from "./schemas";
import { assertCanPay, recordToolCharge } from "./tool-charge-store";
import { parseWebUrl, siteOf, urlKey } from "./web-urls";

/*
 * The web tools' calls to TinyFish (Search and Fetch), and what the model
 * reads of their answers. Runs inside the tool steps (`web-search.ts`).
 *
 * Errors: what will not get better on a retry (a refused key, an empty
 * wallet, a bad request, a page that cannot be read) is a `FatalError`, so
 * the model sees it at once; a timeout, a 429 or a 5xx is a plain error
 * and the step runs again. The model reads only a short sentence: TinyFish's
 * own message goes to the server log.
 */

const UNAVAILABLE = "Web search is unavailable right now.";
const TRY_LATER = "Web search did not answer in time. Try again later.";

function client(timeout: number): TinyFish {
  const apiKey = env.TINYFISH_API_KEY;
  if (!apiKey) {
    // env.ts requires the key unless AI_MOCK; reaching here is a bug.
    throw new FatalError(UNAVAILABLE);
  }
  // One SDK retry: the workflow retries the whole step after that.
  return new TinyFish({ apiKey, timeout, maxRetries: 1 });
}

/**
 * Web text made storable: Postgres `jsonb` (tool calls, message parts)
 * refuses NUL characters and half a surrogate pair, and a refused write
 * would fail a lookup that was already made and charged.
 */
function storable(text: string): string {
  return text.replaceAll("\u0000", "").toWellFormed();
}

/** The first `max` UTF-16 units, never ending inside a surrogate pair. */
function sliceUnits(text: string, max: number): string {
  const last = text.charCodeAt(max - 1);
  const splitsPair = max < text.length && last >= 0xd800 && last <= 0xdbff;
  return text.slice(0, splitsPair ? max - 1 : max);
}

function cut(raw: string, max: number): string {
  const text = storable(raw);
  return text.length > max ? `${sliceUnits(text, max - 1).trimEnd()}…` : text;
}

function rethrow(action: string, error: unknown): never {
  if (
    error instanceof AuthenticationError ||
    error instanceof PermissionDeniedError ||
    error instanceof PaymentRequiredError
  ) {
    log.error(
      `[web] TinyFish refused to ${action} (${error.statusCode}; check TINYFISH_API_KEY and the wallet)`,
      localOnly(error.message),
    );
    throw new FatalError(UNAVAILABLE);
  }
  if (
    error instanceof BadRequestError ||
    error instanceof UnprocessableEntityError
  ) {
    log.warn(
      `[web] TinyFish refused a request to ${action}`,
      localOnly(error.message),
    );
    throw new FatalError(`The request to ${action} was refused.`);
  }
  if (
    error instanceof RateLimitError ||
    error instanceof RequestTimeoutError ||
    error instanceof InternalServerError ||
    error instanceof APIConnectionError
  ) {
    log.warn(
      `[web] TinyFish failed to ${action}; retrying`,
      localOnly(error.message),
    );
    throw new Error(TRY_LATER);
  }
  log.error(`[web] could not ${action}`, error);
  throw new FatalError(UNAVAILABLE);
}

const DOMAIN_TYPES = {
  web: "web",
  news: "news",
  research: "research_paper",
} as const;

/** Pure: a TinyFish result as the model and the UI see it; null if unsafe. */
export function toWebResult(result: SearchResult): WebResult | null {
  const url = parseWebUrl(result.url);
  if (!url) {
    return null;
  }
  return {
    title: cut(result.title.trim() || siteOf(url.href), WEB_LIMITS.titleChars),
    url: url.href,
    site: cut(result.site_name.trim() || siteOf(url.href), 100),
    snippet: cut(result.snippet.trim(), WEB_LIMITS.snippetChars),
    ...(result.date ? { date: result.date } : {}),
  };
}

/**
 * Search, charged as one `tinyfish.search` request (`tool-prices.ts`; the
 * fixtures under AI_MOCK are charged too, so the ledger is exercised).
 */
export async function searchTheWeb(
  input: SearchWebInput,
  context: ToolContext,
): Promise<SearchWebOutput> {
  await assertCanPay(context, "tinyfish.search");
  const output = env.AI_MOCK ? mockSearch(input) : await searchTinyFish(input);
  await recordToolCharge(context, "tinyfish.search");
  return output;
}

async function searchTinyFish(input: SearchWebInput): Promise<SearchWebOutput> {
  let response: Awaited<ReturnType<TinyFish["search"]["query"]>>;
  try {
    response = await client(WEB_TIMEOUTS.searchMs).search.query({
      query: input.query,
      ...(input.type ? { domain_type: DOMAIN_TYPES[input.type] } : {}),
    });
  } catch (error) {
    rethrow("search the web", error);
  }
  const results: WebResult[] = [];
  for (const result of response.results) {
    const mapped = toWebResult(result);
    if (mapped) {
      results.push(mapped);
    }
    if (results.length === WEB_LIMITS.results) {
      break;
    }
  }
  return { query: input.query, results };
}

/** Pure: a page's distinct web links, not to itself, up to the limit. */
function linksOf(page: string, links: readonly string[] | undefined) {
  const seen = new Set([urlKey(page)]);
  const kept: string[] = [];
  for (const raw of links ?? []) {
    const url = parseWebUrl(raw);
    const key = url ? urlKey(url.href) : null;
    if (
      url &&
      key &&
      !seen.has(key) &&
      url.href.length <= WEB_LIMITS.urlChars
    ) {
      seen.add(key);
      kept.push(url.href);
      if (kept.length === WEB_LIMITS.pageLinks) {
        break;
      }
    }
  }
  return kept;
}

/** Pure: a fetched page as the model and the UI see it. */
export function toPage(
  requested: string,
  result: FetchResult,
): ReadWebPageOutput {
  const text =
    typeof result.text === "string" ? storable(result.text).trim() : "";
  const final = parseWebUrl(result.final_url ?? "")?.href ?? requested;
  const title = result.title?.trim() || siteOf(final);
  return {
    url: final,
    title: cut(title, WEB_LIMITS.titleChars),
    site: siteOf(final),
    ...(result.description?.trim()
      ? { description: cut(result.description.trim(), WEB_LIMITS.snippetChars) }
      : {}),
    ...(result.published_date ? { publishedDate: result.published_date } : {}),
    text: sliceUnits(text, WEB_LIMITS.pageChars),
    truncated: text.length > WEB_LIMITS.pageChars,
    links: linksOf(final, result.links),
  };
}

/**
 * Read one page, already checked against the chat (`web-store.ts`),
 * charged per page TinyFish returned (`tinyfish.fetch`).
 */
export async function readPage(
  url: string,
  context: ToolContext,
): Promise<ReadWebPageOutput> {
  await assertCanPay(context, "tinyfish.fetch");
  if (env.AI_MOCK) {
    const page = mockPage(url);
    await recordToolCharge(context, "tinyfish.fetch");
    return page;
  }
  let response: Awaited<ReturnType<TinyFish["fetch"]["getContents"]>>;
  try {
    response = await client(WEB_TIMEOUTS.readMs).fetch.getContents({
      urls: [url],
      format: "markdown",
      // The Markdown keeps no links: ask for them apart.
      links: true,
      per_url_timeout_ms: WEB_TIMEOUTS.readMs - 5_000,
    });
  } catch (error) {
    rethrow("read the page", error);
  }
  // A page TinyFish returned was fetched, readable or not: charge it.
  if (response.results.length > 0) {
    await recordToolCharge(context, "tinyfish.fetch", response.results.length);
  }
  const [result] = response.results;
  if (!result || result.text === null || result.text === "") {
    // TinyFish's reason names the page: kept out of the log like any
    // conversation content.
    throw new FatalError(
      "The page could not be read (it may be blocked, empty or not a web page).",
    );
  }
  return toPage(url, result);
}
