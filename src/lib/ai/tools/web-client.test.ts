import {
  AuthenticationError,
  PaymentRequiredError,
  RateLimitError,
} from "@tiny-fish/sdk";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { FatalError } from "workflow";
import { WEB_LIMITS } from "./schemas";

/*
 * The TinyFish client with the SDK's two calls stubbed: what the model reads
 * of an answer, and which failures are final and which the step retries.
 */

vi.mock("server-only", () => ({}));
const settings = vi.hoisted(() => ({ mock: false }));
vi.mock("@/env", () => ({
  env: {
    get AI_MOCK() {
      return settings.mock;
    },
    TINYFISH_API_KEY: "tf-test",
  },
}));
const calls = vi.hoisted(() => ({
  query: vi.fn(),
  getContents: vi.fn(),
  options: [] as unknown[],
}));
vi.mock("@tiny-fish/sdk", async (original) => {
  const actual = await original<typeof import("@tiny-fish/sdk")>();
  class TinyFish {
    search = { query: calls.query };
    fetch = { getContents: calls.getContents };
    constructor(options: unknown) {
      calls.options.push(options);
    }
  }
  return { ...actual, TinyFish };
});

const charges = vi.hoisted(() => ({
  assertCanPay: vi.fn(async () => undefined),
  recordToolCharge: vi.fn(async () => undefined),
}));
vi.mock("./tool-charge-store", () => charges);

const { readPage, searchTheWeb, toPage, toWebResult } = await import(
  "./web-client"
);

const context = {
  userId: "user-1",
  chatId: "chat-1",
  runId: "wrun_1",
  messageId: "message-1",
  toolCallId: "toolu_1",
  toolName: "searchWeb" as const,
  attempt: 1,
  timeZone: null,
};

function status(code: number) {
  return { response: new Response(null, { status: code }) };
}

beforeEach(() => {
  settings.mock = false;
  calls.options.length = 0;
  vi.spyOn(console, "error").mockImplementation(() => undefined);
  vi.spyOn(console, "warn").mockImplementation(() => undefined);
});

afterEach(() => {
  calls.query.mockReset();
  calls.getContents.mockReset();
  charges.assertCanPay.mockClear();
  charges.recordToolCharge.mockClear();
});

describe("toWebResult", () => {
  it("keeps http(s) results, cut to size", () => {
    expect(
      toWebResult({
        position: 1,
        title: "  A title  ",
        url: "https://www.example.com/a",
        site_name: "",
        snippet: "x".repeat(WEB_LIMITS.snippetChars + 50),
      }),
    ).toMatchObject({
      title: "A title",
      url: "https://www.example.com/a",
      site: "example.com",
      snippet: expect.stringMatching(/…$/),
    });
    expect(
      toWebResult({
        position: 2,
        title: "x",
        url: "javascript:alert(1)",
        site_name: "x",
        snippet: "",
      }),
    ).toBeNull();
  });
});

describe("toPage", () => {
  it("prefers the final URL and cuts long pages", () => {
    const page = toPage("https://example.com/old", {
      url: "https://example.com/old",
      final_url: "https://www.example.org/new",
      title: null,
      description: "About it",
      language: null,
      author: null,
      published_date: "2026-12-01",
      format: "markdown",
      text: "y".repeat(WEB_LIMITS.pageChars + 1),
      links: [
        "https://example.org/next",
        "https://www.example.org/new#top",
        "https://example.org/next/",
        "mailto:someone@example.org",
        ...Array.from(
          { length: WEB_LIMITS.pageLinks + 5 },
          (_, index) => `https://example.org/p${index}`,
        ),
      ],
    });
    expect(page).toMatchObject({
      url: "https://www.example.org/new",
      title: "example.org",
      site: "example.org",
      description: "About it",
      publishedDate: "2026-12-01",
      truncated: true,
    });
    expect(page.text).toHaveLength(WEB_LIMITS.pageChars);
    // Web links only, once each, not the page itself, up to the limit.
    expect(page.links?.[0]).toBe("https://example.org/next");
    expect(page.links).toHaveLength(WEB_LIMITS.pageLinks);
    expect(page.links).not.toContain("mailto:someone@example.org");
  });
});

describe("storable web text", () => {
  /** Whether Postgres jsonb would accept it: no NUL, no lone surrogate. */
  const storable = (text: string) =>
    !text.includes("\u0000") && text.isWellFormed();

  it("never cuts a page or a snippet inside an emoji", () => {
    // The emoji's first half sits exactly at the limit.
    const text = `${"y".repeat(WEB_LIMITS.pageChars - 1)}🙂 and more`;
    const page = toPage("https://example.com/", {
      url: "https://example.com/",
      final_url: null,
      title: `${"t".repeat(WEB_LIMITS.titleChars - 2)}🙂🙂`,
      description: null,
      language: null,
      author: null,
      published_date: null,
      format: "markdown",
      text,
      links: [],
    });
    expect(storable(page.text)).toBe(true);
    expect(page.text).toHaveLength(WEB_LIMITS.pageChars - 1);
    expect(storable(page.title)).toBe(true);
    const result = toWebResult({
      position: 1,
      title: "T",
      url: "https://example.com/",
      site_name: "",
      snippet: `${"s".repeat(WEB_LIMITS.snippetChars - 2)}🙂 tail`,
    });
    expect(result && storable(result.snippet)).toBe(true);
  });

  it("drops NUL characters and repairs lone surrogates from the web", () => {
    const page = toPage("https://example.com/", {
      url: "https://example.com/",
      final_url: null,
      title: "Bad\u0000title",
      description: "half \ud83d pair",
      language: null,
      author: null,
      published_date: null,
      format: "markdown",
      text: "a\u0000b \udc00 c",
      links: [],
    });
    expect(page.title).toBe("Badtitle");
    expect(storable(page.text)).toBe(true);
    expect(storable(page.description ?? "")).toBe(true);
  });
});

describe("searchTheWeb", () => {
  it("asks TinyFish with the key and maps the answer", async () => {
    calls.query.mockResolvedValue({
      query: "q",
      total_results: 1,
      page: 0,
      results: [
        {
          position: 1,
          title: "T",
          url: "https://example.com",
          site_name: "Example",
          snippet: "S",
        },
      ],
    });
    const output = await searchTheWeb({ query: "q", type: "news" }, context);
    expect(calls.query).toHaveBeenCalledWith({
      query: "q",
      domain_type: "news",
    });
    expect(calls.options[0]).toMatchObject({
      apiKey: "tf-test",
      maxRetries: 1,
    });
    expect(output.results).toEqual([
      {
        title: "T",
        url: "https://example.com/",
        site: "Example",
        snippet: "S",
      },
    ]);
    // Checked before, charged after, as one search.
    expect(charges.assertCanPay).toHaveBeenCalledWith(
      context,
      "tinyfish.search",
    );
    expect(charges.recordToolCharge).toHaveBeenCalledWith(
      context,
      "tinyfish.search",
    );
  });

  it("answers from fixtures under AI_MOCK, without TinyFish", async () => {
    settings.mock = true;
    const output = await searchTheWeb({ query: "q" }, context);
    expect(output.results.length).toBeGreaterThan(0);
    expect(calls.query).not.toHaveBeenCalled();
  });

  it("fails at once on a refused key or an empty wallet, without details", async () => {
    for (const error of [
      new AuthenticationError("bad key tf-test", status(401)),
      new PaymentRequiredError("top up", status(402)),
    ]) {
      calls.query.mockRejectedValueOnce(error);
      const failure = await searchTheWeb({ query: "q" }, context).catch(
        (e) => e,
      );
      expect(failure).toBeInstanceOf(FatalError);
      expect(failure.message).toBe("Web search is unavailable right now.");
    }
    // A refused request is not charged.
    expect(charges.recordToolCharge).not.toHaveBeenCalled();
  });

  it("lets the step retry a rate limit", async () => {
    calls.query.mockRejectedValueOnce(new RateLimitError("slow", status(429)));
    const failure = await searchTheWeb({ query: "q" }, context).catch((e) => e);
    expect(failure).toBeInstanceOf(Error);
    expect(failure).not.toBeInstanceOf(FatalError);
  });
});

describe("readPage", () => {
  it("charges each page TinyFish returned, readable or not", async () => {
    calls.getContents.mockResolvedValue({
      results: [
        {
          url: "https://example.com/",
          final_url: null,
          title: null,
          description: null,
          language: null,
          author: null,
          published_date: null,
          format: "markdown",
          text: null,
        },
      ],
      errors: [],
    });
    await expect(
      readPage("https://example.com/", context),
    ).rejects.toBeInstanceOf(FatalError);
    expect(charges.recordToolCharge).toHaveBeenCalledWith(
      context,
      "tinyfish.fetch",
      1,
    );
  });

  it("fails at once on a page TinyFish could not read", async () => {
    calls.getContents.mockResolvedValue({
      results: [],
      errors: [{ url: "https://example.com", error: "403" }],
    });
    await expect(
      readPage("https://example.com/", context),
    ).rejects.toBeInstanceOf(FatalError);
    expect(calls.getContents).toHaveBeenCalledWith(
      expect.objectContaining({ urls: ["https://example.com/"], links: true }),
    );
    // Nothing came back, so nothing was fetched or charged.
    expect(charges.recordToolCharge).not.toHaveBeenCalled();
  });
});
