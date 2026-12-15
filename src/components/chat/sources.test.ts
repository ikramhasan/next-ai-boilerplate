import { describe, expect, it } from "vitest";
import { initialOf, sourcesOf } from "./sources";

const search = {
  type: "tool-searchWeb",
  state: "output-available",
  output: {
    query: "durable",
    results: [
      {
        title: "First",
        url: "https://a.example.com/one",
        site: "A",
        snippet: "one",
      },
      {
        title: "Second",
        url: "https://www.b.example.org/two/",
        site: "B",
        snippet: "two",
      },
      {
        title: "Third",
        url: "https://c.example.net/three",
        site: "",
        snippet: "three",
      },
    ],
  },
};

describe("sourcesOf", () => {
  it("lists cited pages first, then read pages, then the other results", () => {
    const sources = sourcesOf([
      search,
      {
        type: "tool-readWebPage",
        state: "output-available",
        output: {
          url: "https://c.example.net/three",
          title: "Third, read",
          site: "c.example.net",
          text: "…",
          truncated: false,
        },
      },
      {
        type: "text",
        text: "See [B](https://b.example.org/two).",
      },
    ]);
    expect(sources.map((source) => source.title)).toEqual([
      "Second",
      "Third",
      "First",
    ]);
    expect(sources[0]).toMatchObject({ cited: true, read: false, site: "B" });
    expect(sources[1]).toMatchObject({
      cited: false,
      read: true,
      site: "c.example.net",
      domain: "c.example.net",
    });
  });

  it("ignores running or failed calls and unsafe URLs", () => {
    expect(
      sourcesOf([
        { ...search, state: "input-available" },
        {
          type: "tool-searchWeb",
          state: "output-available",
          output: {
            query: "x",
            results: [
              {
                title: "Bad",
                url: "javascript:alert(1)",
                site: "",
                snippet: "",
              },
            ],
          },
        },
        { type: "tool-readWebPage", state: "output-error" },
      ]),
    ).toEqual([]);
  });

  it("lists a page once, however often it was found", () => {
    expect(sourcesOf([search, search])).toHaveLength(3);
  });
});

describe("initialOf", () => {
  const of = (site: string, domain = "fallback.example.com") =>
    initialOf({ site, domain });
  it("takes the name's first letter or digit, in any script", () => {
    expect(of("example.com")).toBe("E");
    expect(of("www.example.com")).toBe("E");
    expect(of("«Ünïcode»")).toBe("Ü");
    expect(of("日本経済新聞")).toBe("日");
  });

  it("falls back to the domain, then a question mark", () => {
    expect(of("🚀")).toBe("F");
    expect(of("—", "—")).toBe("?");
  });
});
