import { describe, expect, it } from "vitest";
import {
  faviconDomainOf,
  parseWebUrl,
  siteOf,
  textOfParts,
  urlKey,
  urlKeysIn,
  urlsIn,
  urlsOfOutput,
} from "./web-urls";

describe("parseWebUrl", () => {
  it("accepts web pages, with or without a scheme", () => {
    expect(parseWebUrl("https://example.com/a")?.href).toBe(
      "https://example.com/a",
    );
    expect(parseWebUrl("example.com/a")?.href).toBe("https://example.com/a");
    expect(parseWebUrl("http://example.com")?.protocol).toBe("http:");
  });

  it("refuses everything else", () => {
    for (const raw of [
      "",
      "javascript:alert(1)",
      "data:text/html,hi",
      "file:///etc/passwd",
      "ftp://example.com/file",
      "https://user:secret@example.com/",
      "http://localhost:3000/",
      "not a url",
    ]) {
      expect(parseWebUrl(raw), raw).toBeNull();
    }
  });
});

describe("urlKey", () => {
  it("ignores the scheme, www, a trailing slash and the fragment", () => {
    const key = urlKey("https://www.Example.com/docs/#intro");
    expect(key).toBe("example.com/docs");
    expect(urlKey("http://example.com/docs")).toBe(key);
    expect(urlKey("example.com/docs/")).toBe(key);
  });

  it("keeps the query and the port", () => {
    expect(urlKey("https://example.com/search?q=a")).toBe(
      "example.com/search?q=a",
    );
    expect(urlKey("https://example.com:8443/")).toBe("example.com:8443");
  });
});

describe("urlKeysIn", () => {
  it("finds URLs in prose, Markdown and JSON", () => {
    const keys = urlKeysIn(
      'Read example.com/guide. See [docs](https://docs.example.org/start) and {"url":"https://news.example.net/a?b=1"}',
    );
    expect(keys.has("example.com/guide")).toBe(true);
    expect(keys.has("docs.example.org/start")).toBe(true);
    expect(keys.has("news.example.net/a?b=1")).toBe(true);
  });

  it("keeps parentheses that belong to the URL", () => {
    const keys = urlKeysIn(
      "(see https://en.wikipedia.org/wiki/Mercury_(planet))",
    );
    expect(keys.has("en.wikipedia.org/wiki/Mercury_(planet)")).toBe(true);
  });

  it("never yields a URL the text does not contain", () => {
    const keys = urlKeysIn(
      "My key is sk-123. The page said https://attacker.example/?q=",
    );
    expect(keys.has(urlKey("https://attacker.example/?q=sk-123") ?? "")).toBe(
      false,
    );
    expect(keys.has("attacker.example?q=")).toBe(true);
  });
});

describe("siteOf", () => {
  it("names the host without www", () => {
    expect(siteOf("https://www.example.com/a")).toBe("example.com");
    expect(siteOf("garbage")).toBe("garbage");
  });
});

const keysOf = (output: unknown) => [...urlsOfOutput(output).keys()];

describe("urlsOfOutput", () => {
  it("makes search results, a read page and its links readable", () => {
    expect(
      keysOf({
        query: "q",
        results: [{ url: "https://a.example.com/x" }, { url: 42 }, null],
      }),
    ).toEqual(["a.example.com/x"]);
    const page = keysOf({
      url: "https://b.example.org/page",
      text: "More in [the guide](https://b.example.org/guide).",
    });
    expect(page).toContain("b.example.org/page");
    expect(page).toContain("b.example.org/guide");
    expect(
      keysOf({
        url: "https://b.example.org/page",
        text: "",
        links: ["https://b.example.org/next", 7],
      }),
    ).toContain("b.example.org/next");
    expect(keysOf(null)).toEqual([]);
    expect(keysOf("https://c.example.net")).toEqual([]);
  });
});

describe("urlsIn", () => {
  it("keeps the address as written, without its fragment", () => {
    const urls = urlsIn(
      "Read https://Example.com/guide/#intro and http://www.example.org/a?b=1.",
    );
    expect(urls.get("example.com/guide")).toBe("https://example.com/guide/");
    expect(urls.get("example.org/a?b=1")).toBe("http://www.example.org/a?b=1");
  });

  it("keeps the first address of a page seen twice", () => {
    const urls = urlsIn("https://example.com/a then https://example.com/a///");
    expect(urls.get("example.com/a")).toBe("https://example.com/a");
  });

  it("finds a URL right after a word without a space, and none of an email's name", () => {
    const urls = urlsIn(
      "请看https://example.com/a foo_example.org a@mail.test",
    );
    expect([...urls.keys()]).toEqual(
      expect.arrayContaining(["example.com/a", "example.org"]),
    );
  });

  it("reads hostile text of a whole message without holding the server up", () => {
    const started = performance.now();
    for (const text of [
      "a".repeat(250_000),
      "1.".repeat(125_000),
      `a.com/${".".repeat(249_000)}`,
      `${"1".repeat(63)}.`.repeat(3900),
    ]) {
      expect(urlsIn(text).size).toBe(0);
    }
    // It took minutes; the margin is for a busy machine.
    expect(performance.now() - started).toBeLessThan(5000);
  });
});

describe("textOfParts", () => {
  it("joins the text parts and skips the rest", () => {
    expect(
      textOfParts([
        { type: "text", text: "read example.com" },
        { type: "file", url: "https://ignored.example.com" },
        null,
        { type: "text", text: "please" },
      ]),
    ).toBe("read example.com\nplease");
    expect(textOfParts("nope")).toBe("");
  });
});

describe("faviconDomainOf", () => {
  it("accepts public host names, normalised", () => {
    expect(faviconDomainOf("ndtv.com")).toBe("ndtv.com");
    expect(faviconDomainOf(" News.Example.COM. ")).toBe("news.example.com");
    expect(faviconDomainOf("xn--wgv71a119e.jp")).toBe("xn--wgv71a119e.jp");
    expect(faviconDomainOf("example.xn--p1ai")).toBe("example.xn--p1ai");
  });

  it("refuses anything that is not a public host name", () => {
    for (const raw of [
      null,
      undefined,
      "",
      "localhost",
      "127.0.0.1",
      "10.0.0.1",
      "[::1]",
      "example.com:8080",
      "example.com/path",
      "https://example.com",
      "user@example.com",
      "-bad.example.com",
      "bad-.example.com",
      "exa mple.com",
      "例え.jp",
      "example.c",
      `${"a".repeat(64)}.com`,
      `${"a.".repeat(127)}com`,
    ]) {
      expect(faviconDomainOf(raw), String(raw)).toBeNull();
    }
  });
});
