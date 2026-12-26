/*
 * Anthropic reports a compaction call's usage per sampling iteration
 * (`usage.iterations`): the summary is a `compaction` entry, and the
 * top-level fields count only the other iterations (none, for an on-demand
 * compaction). `@ai-sdk/anthropic` sums the iterations' input and output
 * but takes the cache reads and writes from the top level, so a summary's
 * cache tokens (it reads the conversation's cached prefix and writes the
 * rest) would go unbilled. `withCompactionCache` adds them back, with
 * their 5-minute / 1-hour split, before the call is priced. Pure.
 */

type Raw = Record<string, unknown>;

function asRecord(value: unknown): Raw | undefined {
  return typeof value === "object" && value !== null && !Array.isArray(value)
    ? (value as Raw)
    : undefined;
}

function count(value: unknown): number {
  return typeof value === "number" && Number.isFinite(value) && value > 0
    ? value
    : 0;
}

interface IterationCache {
  read: number;
  write5m: number;
  write1h: number;
}

/** The cache tokens of the `compaction` iterations in a raw usage. */
export function compactionCacheTokens(raw: unknown): IterationCache {
  const total: IterationCache = { read: 0, write5m: 0, write1h: 0 };
  const iterations = asRecord(raw)?.iterations;
  if (!Array.isArray(iterations)) {
    return total;
  }
  for (const entry of iterations) {
    const iteration = asRecord(entry);
    if (iteration?.type !== "compaction") {
      continue;
    }
    total.read += count(iteration.cache_read_input_tokens);
    const written = count(iteration.cache_creation_input_tokens);
    const split = asRecord(iteration.cache_creation);
    const fiveMinute = count(split?.ephemeral_5m_input_tokens);
    const oneHour = count(split?.ephemeral_1h_input_tokens);
    if (fiveMinute + oneHour === written) {
      total.write5m += fiveMinute;
      total.write1h += oneHour;
    } else {
      // Unknown split: the dearer rate rather than undercharging.
      total.write1h += written;
    }
  }
  return total;
}

/** Characters per token in `estimatePromptTokens` (the output estimate's). */
const CHARS_PER_TOKEN = 3.5;

/**
 * A rough token count of a prompt (its text, and its files by type and
 * size), for a call cut off before the provider reported its input: an
 * answer stopped before the response started, or a summary, whose input
 * Anthropic reports only at the end (`message_start` says 0). Without this
 * such a call would be charged no input at all.
 */
export function estimatePromptTokens(prompt: readonly unknown[]): number {
  return Math.ceil(textLength(prompt) / CHARS_PER_TOKEN) + fileTokens(prompt);
}

/** What a stored image (2576 px at most) costs, at least. */
const IMAGE_TOKENS = 1_600;
/** A PDF page: its text and its picture. */
const PDF_PAGE_TOKENS = 2_000;
/** Bytes and pages to guess by when nobody noted a PDF's pages. */
const PDF_PAGE_BYTES = 100_000;
const MAX_GUESSED_PAGES = 100;

/**
 * The pages of the PDFs in a prompt, by their bytes: counted at upload, and
 * nothing a provider's file part has a place for.
 */
const pdfPages = new WeakMap<Uint8Array, number>();

export function notePdfPages(bytes: Uint8Array, pages: number): void {
  pdfPages.set(bytes, pages);
}

function pagesOf(bytes: Uint8Array): number {
  return (
    pdfPages.get(bytes) ??
    Math.min(MAX_GUESSED_PAGES, Math.ceil(bytes.byteLength / PDF_PAGE_BYTES))
  );
}

/** The tokens of the files in `value` (provider file parts with bytes). */
function fileTokens(value: unknown): number {
  if (Array.isArray(value)) {
    return value.reduce<number>((sum, item) => sum + fileTokens(item), 0);
  }
  const part = asRecord(value);
  if (!part) {
    return 0;
  }
  if (part.type !== "file") {
    return fileTokens(part.content);
  }
  const bytes = asRecord(part.data)?.data;
  if (!(bytes instanceof Uint8Array)) {
    return 0;
  }
  const mediaType = typeof part.mediaType === "string" ? part.mediaType : "";
  if (mediaType.startsWith("text/")) {
    return Math.ceil(bytes.byteLength / CHARS_PER_TOKEN);
  }
  return mediaType === "application/pdf"
    ? pagesOf(bytes) * PDF_PAGE_TOKENS
    : IMAGE_TOKENS;
}

/** Keys whose values are not text the model reads (bytes, signatures). */
const SKIPPED_KEYS = new Set(["data", "providerOptions"]);

/** The characters of every string in `value`, skipping bytes. */
function textLength(value: unknown): number {
  if (typeof value === "string") {
    return value.length;
  }
  if (Array.isArray(value)) {
    return value.reduce<number>((sum, item) => sum + textLength(item), 0);
  }
  if (
    typeof value !== "object" ||
    value === null ||
    value instanceof Uint8Array ||
    value instanceof URL
  ) {
    return 0;
  }
  let chars = 0;
  for (const [key, item] of Object.entries(value)) {
    if (!SKIPPED_KEYS.has(key)) {
      chars += textLength(item);
    }
  }
  return chars;
}

/** The SDK's usage shape (LanguageModelV4), as far as this needs it. */
interface Usage {
  inputTokens: {
    total: number | undefined;
    noCache: number | undefined;
    cacheRead: number | undefined;
    cacheWrite: number | undefined;
  };
  raw?: unknown;
}

/**
 * `usage` with the compaction iterations' cache reads and writes counted
 * (and the raw TTL split to match). Unchanged when there are none.
 */
export function withCompactionCache<T extends Usage>(usage: T): T {
  const extra = compactionCacheTokens(usage.raw);
  const written = extra.write5m + extra.write1h;
  if (extra.read + written === 0) {
    return usage;
  }
  const raw = asRecord(usage.raw) ?? {};
  const split = asRecord(raw.cache_creation);
  const cacheWrite = (usage.inputTokens.cacheWrite ?? 0) + written;
  return {
    ...usage,
    inputTokens: {
      ...usage.inputTokens,
      total: (usage.inputTokens.total ?? 0) + extra.read + written,
      cacheRead: (usage.inputTokens.cacheRead ?? 0) + extra.read,
      cacheWrite,
    },
    raw: {
      ...raw,
      cache_creation: {
        ...split,
        ephemeral_5m_input_tokens:
          count(split?.ephemeral_5m_input_tokens) + extra.write5m,
        ephemeral_1h_input_tokens:
          count(split?.ephemeral_1h_input_tokens) + extra.write1h,
      },
    },
  };
}
