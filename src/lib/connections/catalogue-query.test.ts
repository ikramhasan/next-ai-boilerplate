import { describe, expect, it } from "vitest";
import {
  clampPage,
  clampPageSize,
  containsPattern,
  normaliseQuery,
  pageCountOf,
} from "./catalogue-query";
import { CATALOGUE_MAX_PAGE_SIZE, CATALOGUE_MAX_QUERY_CHARS } from "./limits";

describe("containsPattern", () => {
  it.each([
    ["gmail", "%gmail%"],
    ["100%", "%100\\%%"],
    ["_21risk", "%\\_21risk%"],
    ["a\\b", "%a\\\\b%"],
    ["%_\\", "%\\%\\_\\\\%"],
  ])("%s → %s", (term, pattern) => {
    expect(containsPattern(term)).toBe(pattern);
  });
});

describe("normaliseQuery", () => {
  it("trims, collapses whitespace and caps the length", () => {
    expect(normaliseQuery("  google \n  docs ")).toBe("google docs");
    expect(normaliseQuery(undefined)).toBe("");
    expect(normaliseQuery(null)).toBe("");
    expect(normaliseQuery("x".repeat(500))).toHaveLength(
      CATALOGUE_MAX_QUERY_CHARS,
    );
  });
});

describe("paging", () => {
  it("clamps the page size", () => {
    expect(clampPageSize(undefined)).toBe(24);
    expect(clampPageSize(Number.NaN)).toBe(24);
    expect(clampPageSize(0)).toBe(1);
    expect(clampPageSize(-5)).toBe(1);
    expect(clampPageSize(12.7)).toBe(12);
    expect(clampPageSize(10_000)).toBe(CATALOGUE_MAX_PAGE_SIZE);
  });

  it("counts at least one page", () => {
    expect(pageCountOf(0, 24)).toBe(1);
    expect(pageCountOf(24, 24)).toBe(1);
    expect(pageCountOf(25, 24)).toBe(2);
  });

  it("clamps the page into range", () => {
    expect(clampPage(undefined, 5)).toBe(1);
    expect(clampPage(Number.NaN, 5)).toBe(1);
    expect(clampPage(Number.POSITIVE_INFINITY, 5)).toBe(1);
    expect(clampPage(0, 5)).toBe(1);
    expect(clampPage(-3, 5)).toBe(1);
    expect(clampPage(3.9, 5)).toBe(3);
    expect(clampPage(99, 5)).toBe(5);
    expect(clampPage(2, 0)).toBe(1);
  });
});
