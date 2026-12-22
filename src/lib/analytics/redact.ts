/*
 * What may leave for the analytics provider (AGENTS.md "Analytics"): no
 * conversation content, no secrets, no addresses in free text. Pure and
 * client-safe; both the server's and the browser's client run everything
 * they send through it. Anything not known to be safe is withheld.
 */

const MAX_TEXT = 500;
const MAX_READ = 2000;
const WITHHELD = "[message withheld]";

const EMAIL = /[^\s@"'<>()]+@[^\s@"'<>()]+\.[^\s@"'<>()]+/g;
const KEYS: readonly [RegExp, string][] = [
  [
    /-----BEGIN [A-Z ]{0,40}PRIVATE KEY-----[\s\S]*?(?:-----END [A-Z ]{0,40}PRIVATE KEY-----|$)/g,
    "[key]",
  ],
  [/\b(?:sk|pk|rk|phc|phx|phs|whsec|creem)[-_][\w-]{8,}/gi, "[key]"],
  [
    /\b(?:gh[oprsu]_|github_pat_|glpat-|hf_|npm_|xox[a-z]-|AIza)[\w-]{16,}/g,
    "[key]",
  ],
  [/\b(?:AKIA|ASIA)[A-Z\d]{16}\b/g, "[key]"],
  // A signed token (JWT).
  [/\beyJ[\w-]{8,}\.[\w-]+(?:\.[\w-]*)?/g, "[key]"],
  // Lower case is also an ordinary word.
  [/\bBearer\s+\S+/g, "Bearer [key]"],
  [/\bbearer\s+\S{16,}/gi, "Bearer [key]"],
  [
    /([?&](?:next|[\w-]{0,40}(?:token|code|invite|secret|key|signature|password))=)[^&\s"']+/gi,
    "$1[redacted]",
  ],
  // `DB_PASSWORD=…`, `"apiKey": "…"`, `password: …`.
  [
    /((?:password|passwd|secret|token|(?:api|access|private|secret)[-_]?key)["']?\s{0,4}[=:]\s{0,4}["']?)[^\s"',;&[\]]{6,}/gi,
    "$1[redacted]",
  ],
  [/\b(\w+:\/\/)[^/\s:@]+:[^/\s@]+@/g, "$1[redacted]@"],
];

/** Keys and tokens, known by their shape, wherever they are written. */
export function withoutKeys(text: string): string {
  let out = text;
  for (const [pattern, replacement] of KEYS) {
    out = out.replace(pattern, replacement);
  }
  return out;
}

/** What Postgres names in quotes; anything else it quotes is a value. */
const NAMED =
  /((?:relation|table|column|constraint|index|function|schema|operator|database|role) )?"([^"]*)(?:"|$)/gi;
/** `(reading 'foo')`: the property a script tripped over. */
const PROPERTY = /(^|[\s(:])((?:reading|setting) )?'([^']*)(?:'|$)/g;
/** A parse error quotes its input, which can hold quotes of its own. */
const PARSING = /JSON|Unexpected |Expected /;
const FIRST_QUOTE = /["'`\u2018\u201c]/;
/** An address keeps its site: paths and queries hold ids and tokens. */
const ADDRESS = /\b(https?:\/\/)(?:[^\s/@"'<>]*@)?([^\s/?#"'<>]+)[^\s"'<>]*/gi;

function withoutQuotes(text: string): string {
  if (PARSING.test(text)) {
    const at = text.search(FIRST_QUOTE);
    return at === -1 ? text : `${text.slice(0, at)}…`;
  }
  return text
    .replace(NAMED, (quoted, noun: string | undefined) =>
      noun ? quoted : '"…"',
    )
    .replace(PROPERTY, (quoted, before: string, verb: string | undefined) =>
      verb ? quoted : `${before}'…'`,
    )
    .replace(
      /`[^`]*(?:`|$)|[\u201c\u2018][^\u201d\u2019]*(?:[\u201d\u2019]|$)/g,
      "…",
    );
}

/**
 * Free text of ours (a log line, an error's message). What it quotes may be
 * a user's, so it goes, except names in the database. A failed query keeps
 * its SQL, which has only placeholders, and loses its parameters. Cut to
 * size first: the patterns below never see a long text.
 */
export function redactText(text: string): string {
  const parameters = text.indexOf("params:");
  let out = (parameters === -1 ? text : text.slice(0, parameters))
    .slice(0, MAX_READ)
    .trimEnd();
  if (!out.startsWith("Failed query:")) {
    out = withoutQuotes(out);
  }
  out = withoutKeys(out.replace(ADDRESS, "$1$2/…").replace(EMAIL, "[email]"));
  return out.length > MAX_TEXT ? `${out.slice(0, MAX_TEXT)}…` : out;
}

/**
 * Errors whose message is ours or the runtime's: `error` is Postgres's.
 * Every other class (a provider's, a library's, ours that wrap one) may
 * repeat what it was sent, so its message stays here.
 */
const SPEAKS_FOR_ITSELF =
  /^(?:Error|TypeError|RangeError|ReferenceError|SyntaxError|EvalError|URIError|AggregateError|AbortError|TimeoutError|DrizzleQueryError|error|DatabaseError|ModelCallError\([\w-]+\))$/;

function errorText(name: string, message: string): string {
  return SPEAKS_FOR_ITSELF.test(name) ? redactText(message) : WITHHELD;
}

const MAX_CAUSES = 5;

/**
 * Whether an error, or one behind it, is of a class that never says its
 * name: a library's `class X extends Error` reports itself as a plain
 * `Error`, and may repeat what it was sent.
 */
export function isUnnamed(error: unknown): boolean {
  let current = error;
  for (let depth = 0; depth < MAX_CAUSES; depth += 1) {
    if (!(current instanceof Error)) {
      return false;
    }
    if (current.name === "Error" && current.constructor.name !== "Error") {
      return true;
    }
    current = current.cause;
  }
  return false;
}

/** Set on an exception to keep all its messages here; never sent itself. */
export const WITHHOLD = "withhold_messages";

/** One argument of a log line: plain values only, never an object's fields. */
export function describeLogArg(value: unknown): string {
  if (value instanceof Error) {
    return isUnnamed(value)
      ? `${value.name}: ${WITHHELD}`
      : `${value.name}: ${errorText(value.name, value.message)}`;
  }
  if (typeof value === "string") {
    return redactText(value);
  }
  if (value === null || typeof value !== "object") {
    return String(value);
  }
  return "[object]";
}

type Loose = Record<string, unknown>;

/** A script's address without its query: an inline script's is the page's. */
function cleanFrame(frame: Loose): Loose {
  const out = { ...frame };
  for (const key of ["filename", "abs_path"]) {
    const value = out[key];
    if (typeof value === "string") {
      const path = value.split(/[?#]/, 1)[0] ?? "";
      out[key] =
        /^https?:/.test(path) && !path.includes("/_next/") ? "[page]" : path;
    }
  }
  return out;
}

function cleanEntry(entry: Loose, withheld: boolean): Loose {
  const stacktrace = entry.stacktrace as { frames?: Loose[] } | undefined;
  return {
    ...entry,
    value: withheld
      ? WITHHELD
      : errorText(String(entry.type ?? ""), String(entry.value ?? "")),
    ...(Array.isArray(stacktrace?.frames)
      ? {
          stacktrace: {
            ...stacktrace,
            frames: stacktrace.frames.map(cleanFrame),
          },
        }
      : {}),
  };
}

/**
 * `$exception_list`: each error's message and frames, causes after what they
 * caused. Behind an error whose message stays here, so do the others: what
 * a provider said is often the cause.
 */
export function redactException(properties: Loose): Loose {
  const {
    $exception_message: _message,
    $exception_values: _values,
    $exception_sources: _sources,
    [WITHHOLD]: withhold,
    ...out
  } = properties;
  if (Array.isArray(out.$exception_list)) {
    let withheld = withhold === true;
    out.$exception_list = out.$exception_list.map((entry: Loose) => {
      withheld ||= !SPEAKS_FOR_ITSELF.test(String(entry.type ?? ""));
      return cleanEntry(entry, withheld);
    });
  }
  return out;
}
