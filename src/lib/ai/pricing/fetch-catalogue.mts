import {
  MODELS_DEV_URL,
  type ModelPricing,
  PROVIDER,
  parseAnthropicSlice,
  type SchemaRejection,
} from "./schema.mts";

/*
 * Fetches models.dev's catalogue and keeps only the Anthropic entry.
 *
 * models.dev serves one ~7 MB file for every provider (no per-provider
 * endpoint) with an ETag and `max-age=0, must-revalidate`, so the normal
 * case is a conditional GET that returns an empty 304.
 *
 * Runs under plain Node too (`pnpm prices:sync`): no `@/` imports.
 */

/** Generic on purpose: no project, user or contact details leave the app. */
const USER_AGENT = "model-price-sync/1.0";
const DEFAULT_TIMEOUT_MS = 15_000;
/** Decoded size. The catalogue is ~7 MB today; leave room to grow. */
const DEFAULT_MAX_BYTES = 32 * 1024 * 1024;

export interface FetchCatalogueOptions {
  /** ETag from the last full response; sent as `If-None-Match`. */
  etag?: string | null;
  url?: string;
  timeoutMs?: number;
  maxBytes?: number;
  signal?: AbortSignal;
  /** Injected in tests. */
  fetch?: typeof fetch;
}

export type CatalogueFetchResult =
  | { status: "not-modified"; etag: string | null }
  | {
      status: "ok";
      etag: string | null;
      models: Record<string, ModelPricing>;
      /** Models skipped because their entry did not validate. */
      rejected: SchemaRejection[];
      /** The provider entry exactly as served, for fixtures and debugging. */
      raw: unknown;
    };

/**
 * Fetch the catalogue. Throws on network errors, timeouts, non-2xx/304
 * responses, oversized bodies, invalid JSON or an unusable Anthropic entry;
 * callers decide how to fall back.
 */
export async function fetchAnthropicCatalogue(
  options: FetchCatalogueOptions = {},
): Promise<CatalogueFetchResult> {
  const fetchImpl = options.fetch ?? fetch;
  const timeout = AbortSignal.timeout(options.timeoutMs ?? DEFAULT_TIMEOUT_MS);
  const signal = options.signal
    ? AbortSignal.any([options.signal, timeout])
    : timeout;
  const headers: Record<string, string> = {
    accept: "application/json",
    "user-agent": USER_AGENT,
  };
  if (options.etag) {
    headers["if-none-match"] = options.etag;
  }

  const response = await fetchImpl(options.url ?? MODELS_DEV_URL, {
    headers,
    signal,
    redirect: "follow",
    // Next.js patches `fetch` and would otherwise try to put the 7 MB body
    // in its data cache. Freshness is handled by the layers in price-book.
    cache: "no-store",
  });

  if (response.status === 304) {
    await response.body?.cancel();
    return { status: "not-modified", etag: options.etag ?? null };
  }
  if (!response.ok) {
    await response.body?.cancel();
    throw new Error(`models.dev responded ${response.status}.`);
  }

  const text = await readCapped(
    response,
    options.maxBytes ?? DEFAULT_MAX_BYTES,
  );
  let catalogue: unknown;
  try {
    catalogue = JSON.parse(text);
  } catch {
    throw new Error("models.dev returned invalid JSON.");
  }
  if (typeof catalogue !== "object" || catalogue === null) {
    throw new Error("models.dev returned a non-object catalogue.");
  }
  const raw: unknown = Reflect.get(catalogue, PROVIDER);
  const { models, rejected } = parseAnthropicSlice(raw);
  return {
    status: "ok",
    etag: response.headers.get("etag"),
    models,
    rejected,
    raw,
  };
}

/** Read the body as text, giving up as soon as it passes `maxBytes`. */
async function readCapped(
  response: Response,
  maxBytes: number,
): Promise<string> {
  const declared = Number(response.headers.get("content-length"));
  if (Number.isFinite(declared) && declared > maxBytes) {
    await response.body?.cancel();
    throw new Error(`models.dev response is larger than ${maxBytes} bytes.`);
  }
  if (!response.body) {
    throw new Error("models.dev returned an empty body.");
  }
  const reader = response.body.getReader();
  const chunks: Uint8Array[] = [];
  let total = 0;
  for (;;) {
    const { done, value } = await reader.read();
    if (done) {
      break;
    }
    total += value.byteLength;
    if (total > maxBytes) {
      await reader.cancel();
      throw new Error(`models.dev response is larger than ${maxBytes} bytes.`);
    }
    chunks.push(value);
  }
  const bytes = new Uint8Array(total);
  let offset = 0;
  for (const chunk of chunks) {
    bytes.set(chunk, offset);
    offset += chunk.byteLength;
  }
  return new TextDecoder().decode(bytes);
}
