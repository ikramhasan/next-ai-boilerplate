/*
 * Every limit and timing of connections, in one place. Client-safe.
 */

const SECOND = 1000;
const DAY = 24 * 60 * 60 * SECOND;

/** Composio's REST origin. Always passed to the client explicitly. */
export const COMPOSIO_BASE_URL = "https://backend.composio.dev";

/** Reads and small writes (sessions, links, accounts, tool metadata). */
export const COMPOSIO_REQUEST_TIMEOUT_MS = 20 * SECOND;
/** One catalogue page of up to 1,000 toolkits. */
export const COMPOSIO_CATALOGUE_TIMEOUT_MS = 60 * SECOND;
/**
 * A meta tool call. Search plans with a model and multi-execute runs up to
 * 50 tools against third-party APIs: tens of seconds is normal.
 */
export const COMPOSIO_EXECUTE_TIMEOUT_MS = 120 * SECOND;
/** A sandbox call: Composio stops the code itself after 180 seconds. */
export const COMPOSIO_SANDBOX_TIMEOUT_MS = 200 * SECOND;
/** Fetching a file the sandbox uploaded. */
export const COMPOSIO_DOWNLOAD_TIMEOUT_MS = 30 * SECOND;
/** Retries of idempotent requests on 429, 5xx and connection errors. */
export const COMPOSIO_READ_RETRIES = 2;

/** Toolkits per catalogue page (Composio's maximum). */
export const CATALOGUE_PAGE_SIZE = 1000;
/** A catalogue longer than this many pages is a Composio bug: stop. */
export const CATALOGUE_MAX_PAGES = 20;
/**
 * A sync that returns fewer toolkits than this share of the rows we hold
 * deletes nothing: a truncated answer must not wipe the catalogue.
 */
export const CATALOGUE_MIN_KEEP_RATIO = 0.8;
/** The catalogue page's page size bounds. */
export const CATALOGUE_MAX_PAGE_SIZE = 100;
/** Longest search term kept (longer input is cut). */
export const CATALOGUE_MAX_QUERY_CHARS = 100;

/** Pages of connected accounts followed for one user. */
export const ACCOUNTS_PAGE_SIZE = 100;
export const ACCOUNTS_MAX_PAGES = 10;

/** How long a tool's read/write classification is trusted. */
export const TOOL_METADATA_TTL_MS = 7 * DAY;
/** Tool metadata lookups in flight at once. */
export const TOOL_LOOKUP_CONCURRENCY = 4;

/**
 * Longest meta tool result (as JSON) handed to the model. Composio results
 * can be huge (whole mailboxes, documents); past this they are cut with a
 * note asking the model to narrow the request.
 */
export const MAX_CONNECTION_TOOL_OUTPUT_CHARS = 60_000;
