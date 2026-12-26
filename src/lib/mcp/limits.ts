/*
 * The limits of users' own MCP servers (`src/lib/mcp/`). Client-safe. A
 * server is an address a user typed: nothing it sends may cost us more
 * than these.
 */

/** Servers one user may add. */
export const MAX_MCP_SERVERS = 20;
export const MAX_MCP_NAME_CHARS = 40;
export const MAX_MCP_URL_CHARS = 2000;

/** Custom headers of one server. */
export const MAX_MCP_HEADERS = 20;
export const MAX_MCP_HEADER_NAME_CHARS = 128;
export const MAX_MCP_HEADER_VALUE_CHARS = 8192;
export const MAX_MCP_CLIENT_FIELD_CHARS = 2000;

/** What is kept of a server's lists; the rest is left out. */
export const MAX_MCP_TOOLS = 500;
export const MAX_MCP_LISTED = 500;
export const MAX_MCP_DESCRIPTION_CHARS = 2000;
export const MAX_MCP_SCHEMA_CHARS = 32_000;
/** Nesting of a tool's schema; a deeper one is not used. */
export const MAX_MCP_SCHEMA_DEPTH = 60;
export const MAX_MCP_CATALOGUE_CHARS = 2_000_000;
export const MAX_MCP_INSTRUCTIONS_CHARS = 2000;

/** Tools one search returns to the model, with their input schemas. */
export const MCP_FIND_RESULTS = 8;
/** Characters of JSON Schema one search may return. */
export const MCP_FIND_SCHEMA_CHARS = 40_000;

/** Bytes read of one HTTP response (after decompression). */
export const MAX_MCP_RESPONSE_BYTES = 20 * 1024 * 1024;
/** Bytes of everything one reading of a server's lists may take. */
export const MAX_MCP_LISTS_BYTES = 8 * 1024 * 1024;
/** Bytes of a prompt, or of suggestions for one of its arguments. */
export const MAX_MCP_PROMPT_BYTES = 1024 * 1024;
/** Requests and notifications a server may send on one connection. */
export const MAX_MCP_SERVER_REQUESTS = 50;
export const MAX_MCP_SERVER_NOTIFICATIONS = 5000;
/** Characters of one question of a server (JSON), and of its `requestState`. */
export const MAX_MCP_REQUEST_CHARS = 64_000;
export const MAX_MCP_TASK_ID_CHARS = 2000;
/** Words of a tool search that count. */
export const MAX_MCP_FIND_WORDS = 12;
/** Servers of one user whose lists are read at the same time. */
export const MCP_REFRESHES_AT_ONCE = 4;
/** The same for OAuth documents and token answers. */
export const MAX_MCP_AUTH_RESPONSE_BYTES = 512 * 1024;

/** Characters of a call's text or data the model reads. */
export const MAX_MCP_OUTPUT_CHARS = 60_000;
/** Files one call may add to the answer. */
export const MAX_MCP_FILES_PER_CALL = 5;
/** Calls and resource reads in one run. */
export const MAX_MCP_CALLS_PER_RUN = 60;

/** Milliseconds. */
export const MCP_TIMEOUTS = {
  /** Opening a TCP and TLS connection. */
  connect: 10_000,
  /** Finding out what a server speaks, and its lists. */
  setup: 20_000,
  /** Reading all of its lists, connecting included. */
  lists: 40_000,
  /** A call, without news from the server. */
  call: 120_000,
  /** A call, however much progress it reports. */
  callTotal: 5 * 60_000,
  /** Between two streams it opens to listen, whatever the server says. */
  streamGap: 500,
  /** One request to an authorization server. */
  auth: 15_000,
  /** Refreshing a token, all of its requests. */
  refresh: 40_000,
  /** How long a server's question waits for the user. */
  input: 10 * 60_000,
  /** The same on an open connection (older servers): it holds a worker. */
  inputOpen: 5 * 60_000,
  /** How long a long-running task is followed. */
  task: 15 * 60_000,
  /** How long a sign-in may take. */
  signIn: 10 * 60_000,
} as const;

/** A user's calls to their servers at one time, waiting ones included. */
export const MAX_MCP_CALLS_AT_ONCE = 6;
/** Questions of one user that wait on open connections at one time. */
export const MAX_MCP_OPEN_QUESTIONS = 2;

/** Rounds of "the server needs more input" in one call. */
export const MAX_MCP_INPUT_ROUNDS = 10;

/** Bounds on how often a long-running task is asked about. */
export const MCP_TASK_POLL = { min: 2000, max: 60_000, fallback: 5000 };

/** How long a server's lists are used when it does not say, and at most. */
export const MCP_CATALOGUE_TTL = {
  min: 60_000,
  fallback: 10 * 60_000,
  max: 24 * 60 * 60_000,
};
