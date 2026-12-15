import type { AppHref } from "@/i18n/navigation";
import { normaliseQuery } from "./catalogue-query";
import type { ConnectionsFilter } from "./types";

/*
 * The `/connections` page's URL state: `?q=&page=&filter=`. Pure and
 * client-safe: the server parses the page's search params with it and the
 * client writes the next URL with its inverse, so a link, Back/Forward and
 * a shared URL all land on the same list.
 *
 * Parsing is forgiving: anything that does not validate falls back to the
 * default instead of failing the page.
 */

/** Cards per page: fills 1, 2, 3 and 4 columns evenly. */
export const CONNECTIONS_PAGE_SIZE = 24;

/** A page number past this is a hand-edited URL; the list clamps it. */
const MAX_PAGE = 100_000;

const CONNECTIONS_FILTERS = [
  "all",
  "connected",
] as const satisfies readonly ConnectionsFilter[];

export interface ConnectionsListState {
  /** The search, normalised (trimmed, collapsed, capped); "" for none. */
  q: string;
  /** 1-based. */
  page: number;
  filter: ConnectionsFilter;
}

export const DEFAULT_CONNECTIONS_STATE: ConnectionsListState = {
  q: "",
  page: 1,
  filter: "all",
};

/** What Next.js gives a page (`await searchParams`) or a `URLSearchParams`. */
export type SearchParamsInput =
  | URLSearchParams
  | Record<string, string | string[] | undefined>;

function first(input: SearchParamsInput, key: string): string | undefined {
  if (input instanceof URLSearchParams) {
    return input.get(key) ?? undefined;
  }
  const value = input[key];
  return Array.isArray(value) ? value[0] : value;
}

function parsePage(value: string | undefined): number {
  if (value === undefined || !/^\d{1,6}$/.test(value)) {
    return 1;
  }
  const page = Number(value);
  return page >= 1 && page <= MAX_PAGE ? page : 1;
}

function isFilter(value: string | undefined): value is ConnectionsFilter {
  return (CONNECTIONS_FILTERS as readonly string[]).includes(value ?? "");
}

export function parseConnectionsState(
  input: SearchParamsInput,
): ConnectionsListState {
  const filter = first(input, "filter");
  return {
    q: normaliseQuery(first(input, "q")),
    page: parsePage(first(input, "page")),
    filter: isFilter(filter) ? filter : "all",
  };
}

/** The inverse of `parseConnectionsState`: defaults are left out. */
export function connectionsStateToParams(
  state: ConnectionsListState,
): URLSearchParams {
  const params = new URLSearchParams();
  const q = normaliseQuery(state.q);
  if (q) {
    params.set("q", q);
  }
  if (state.filter !== "all") {
    params.set("filter", state.filter);
  }
  if (Number.isInteger(state.page) && state.page > 1) {
    params.set("page", String(state.page));
  }
  return params;
}

/** `/connections` with the state's query, for links. */
export function connectionsHref(state: ConnectionsListState): AppHref {
  const query = connectionsStateToParams(state).toString();
  return query ? `/connections?${query}` : "/connections";
}
