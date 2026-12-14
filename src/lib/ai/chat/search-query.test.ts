import { describe, expect, it } from "vitest";
import {
  HIT_END,
  HIT_START,
  parseHeadline,
  SEARCH_QUERY_MAX_LENGTH,
  toTsQuery,
} from "./search-query";

const hit = (word: string) => `${HIT_START}${word}${HIT_END}`;
const uncut = { cutStart: false, cutEnd: false };

describe("toTsQuery", () => {
  it("requires every word, each as a prefix", () => {
    expect(toTsQuery("postgres migrat")).toBe("'postgres':* & 'migrat':*");
  });

  it("matches one-character words whole", () => {
    expect(toTsQuery("a plan")).toBe("'a' & 'plan':*");
  });

  it("quotes words, so operators are text", () => {
    expect(toTsQuery("it's a\\b (x|y)")).toBe(
      "'it''s':* & 'a\\\\b':* & '(x|y)':*",
    );
    expect(toTsQuery("!foo & bar:*")).toBe("'!foo':* & 'bar:*':*");
  });

  it("is null when nothing searchable is left", () => {
    expect(toTsQuery("")).toBeNull();
    expect(toTsQuery("   ")).toBeNull();
    expect(toTsQuery("!!! & | :*")).toBeNull();
  });

  it("drops punctuation-only words and keeps the others", () => {
    expect(toTsQuery("— café")).toBe("'café':*");
  });

  it("handles non-Latin scripts", () => {
    expect(toTsQuery("привет 東京")).toBe("'привет':* & '東京':*");
  });

  it("caps the length and the number of words", () => {
    const words = Array.from({ length: 20 }, (_, index) => `w${index}`);
    expect(toTsQuery(words.join(" "))?.split(" & ")).toHaveLength(8);
    const long = toTsQuery("x".repeat(SEARCH_QUERY_MAX_LENGTH + 50));
    expect(long).toBe(`'${"x".repeat(SEARCH_QUERY_MAX_LENGTH)}':*`);
  });
});

describe("parseHeadline", () => {
  it("splits hits from the text around them", () => {
    expect(
      parseHeadline(`run the ${hit("migrations")} now`, uncut).segments,
    ).toEqual([
      { text: "run the ", hit: false },
      { text: "migrations", hit: true },
      { text: " now", hit: false },
    ]);
  });

  it("removes markdown markers and line breaks", () => {
    const headline = `plan.\n\n## Step one\n\nFirst, **run the ${hit("migrations")}** with \`pnpm db:${hit("migrate")}\`.`;
    expect(parseHeadline(headline, uncut).segments).toEqual([
      { text: "plan. Step one First, run the ", hit: false },
      { text: "migrations", hit: true },
      { text: " with pnpm db:", hit: false },
      { text: "migrate", hit: true },
      { text: ".", hit: false },
    ]);
  });

  it("keeps underscores and single asterisks in words", () => {
    expect(
      parseHeadline(`set ${hit("snake_case")} to 2*3`, uncut).segments,
    ).toEqual([
      { text: "set ", hit: false },
      { text: "snake_case", hit: true },
      { text: " to 2*3", hit: false },
    ]);
  });

  it("removes list markers only at the start of a line", () => {
    expect(
      parseHeadline(`- ${hit("one")} - two\n- three`, uncut).segments,
    ).toEqual([
      { text: "one", hit: true },
      { text: " - two three", hit: false },
    ]);
  });

  it("drops unbalanced marks instead of showing them", () => {
    expect(parseHeadline(`a ${HIT_START}b c`, uncut).segments).toEqual([
      { text: "a b c", hit: false },
    ]);
  });

  it("passes markup through as text", () => {
    expect(
      parseHeadline(`<img src=x onerror=alert(1)> ${hit("x")}`, uncut).segments,
    ).toEqual([
      { text: "<img src=x onerror=alert(1)> ", hit: false },
      { text: "x", hit: true },
    ]);
  });

  it("carries the cut flags", () => {
    expect(
      parseHeadline(hit("a"), { cutStart: true, cutEnd: false }),
    ).toMatchObject({ cutStart: true, cutEnd: false });
  });
});
