// @vitest-environment node
import { describe, expect, it, vi } from "vitest";
import { fetchAnthropicCatalogue } from "./fetch-catalogue.mts";
import anthropicSlice from "./fixtures/models-dev-anthropic.json";

const catalogue = JSON.stringify({
  anthropic: anthropicSlice,
  someOtherProvider: { id: "other", models: {} },
});

function fakeFetch(
  respond: (url: string, init: RequestInit) => Response | Promise<Response>,
) {
  return vi.fn<typeof fetch>((input, init) =>
    Promise.resolve(respond(String(input), init ?? {})),
  );
}

describe("fetchAnthropicCatalogue", () => {
  it("sends a conditional, generic request and parses the Anthropic entry", async () => {
    const fetch = fakeFetch(
      () =>
        new Response(catalogue, {
          status: 200,
          headers: { etag: 'W/"v2"', "content-type": "application/json" },
        }),
    );
    const result = await fetchAnthropicCatalogue({ etag: 'W/"v1"', fetch });

    const [url, init] = fetch.mock.calls[0] ?? [];
    expect(url).toBe("https://models.dev/api.json");
    expect(init?.headers).toEqual({
      accept: "application/json",
      "if-none-match": 'W/"v1"',
      "user-agent": "model-price-sync/1.0",
    });
    expect(init?.cache).toBe("no-store");
    expect(init?.signal).toBeInstanceOf(AbortSignal);

    expect(result.status).toBe("ok");
    if (result.status === "ok") {
      expect(result.etag).toBe('W/"v2"');
      expect(Object.keys(result.models)).toHaveLength(16);
      expect(result.models["claude-opus-5-5"]?.standard.input).toBe(4);
      expect(result.raw).toEqual(anthropicSlice);
    }
  });

  it("omits If-None-Match without an ETag", async () => {
    const fetch = fakeFetch(() => new Response(catalogue));
    await fetchAnthropicCatalogue({ fetch });
    expect(fetch.mock.calls[0]?.[1]?.headers).not.toHaveProperty(
      "if-none-match",
    );
  });

  it("returns not-modified on 304", async () => {
    const fetch = fakeFetch(() => new Response(null, { status: 304 }));
    await expect(
      fetchAnthropicCatalogue({ etag: 'W/"v1"', fetch }),
    ).resolves.toEqual({ status: "not-modified", etag: 'W/"v1"' });
  });

  it("throws on an error status", async () => {
    const fetch = fakeFetch(() => new Response("oops", { status: 503 }));
    await expect(fetchAnthropicCatalogue({ fetch })).rejects.toThrow(
      "models.dev responded 503.",
    );
  });

  it("throws on invalid JSON or a missing Anthropic entry", async () => {
    await expect(
      fetchAnthropicCatalogue({
        fetch: fakeFetch(() => new Response("{nope")),
      }),
    ).rejects.toThrow("invalid JSON");
    await expect(
      fetchAnthropicCatalogue({
        fetch: fakeFetch(() => new Response(JSON.stringify({ other: {} }))),
      }),
    ).rejects.toThrow('"anthropic" entry is invalid');
  });

  it("refuses a body over the size cap, declared or streamed", async () => {
    const declared = fakeFetch(
      () => new Response("{}", { headers: { "content-length": "999999999" } }),
    );
    await expect(
      fetchAnthropicCatalogue({ fetch: declared, maxBytes: 1000 }),
    ).rejects.toThrow("larger than 1000 bytes");

    // No content-length: the cap must hold while streaming.
    let pulled = 0;
    const endless = new ReadableStream<Uint8Array>({
      pull(controller) {
        pulled += 1;
        controller.enqueue(new Uint8Array(400));
      },
    });
    const streamed = fakeFetch(() => new Response(endless));
    await expect(
      fetchAnthropicCatalogue({ fetch: streamed, maxBytes: 1000 }),
    ).rejects.toThrow("larger than 1000 bytes");
    expect(pulled).toBeLessThan(10);
  });

  it("gives up after the timeout", async () => {
    const hanging = vi.fn<typeof fetch>(
      (_input, init) =>
        new Promise((_resolve, reject) => {
          init?.signal?.addEventListener("abort", () =>
            reject(init.signal?.reason),
          );
        }),
    );
    await expect(
      fetchAnthropicCatalogue({ fetch: hanging, timeoutMs: 20 }),
    ).rejects.toThrow(/timeout|aborted/i);
  });
});
