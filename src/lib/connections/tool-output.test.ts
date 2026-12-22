import { describe, expect, it } from "vitest";
import { MAX_CONNECTION_TOOL_OUTPUT_CHARS } from "./limits";
import {
  capToolOutput,
  humanizeToolSlug,
  TRUNCATION_NOTE,
} from "./tool-output";

describe("capToolOutput", () => {
  it("returns a result that fits unchanged", () => {
    const data = { results: [{ ok: true }] };
    expect(capToolOutput(data)).toEqual(data);
    expect(capToolOutput(null)).toBeNull();
    expect(capToolOutput(undefined)).toBeUndefined();
  });

  it("drops what Postgres refuses, at any depth", () => {
    expect(capToolOutput({ a: ["x\u0000y", { "k\u0000": "\ud83d" }] })).toEqual(
      {
        a: ["xy", { k: "\ufffd" }],
      },
    );
  });

  it("cuts a long result and says so", () => {
    const data = { rows: "x".repeat(MAX_CONNECTION_TOOL_OUTPUT_CHARS * 2) };
    const capped = capToolOutput(data) as Record<string, unknown>;
    expect(capped.truncated).toBe(true);
    expect(capped.note).toBe(TRUNCATION_NOTE);
    expect(capped.originalChars).toBe(JSON.stringify(data).length);
    expect(String(capped.partialJson)).toMatch(/^\{"rows":"xxx/);
    expect(JSON.stringify(capped).length).toBeLessThanOrEqual(
      MAX_CONNECTION_TOOL_OUTPUT_CHARS,
    );
    expect(JSON.stringify(capped).length).toBeGreaterThan(
      MAX_CONNECTION_TOOL_OUTPUT_CHARS - 50,
    );
  });

  it("stays within the limit when the JSON escapes heavily", () => {
    const data = { quotes: '"\\'.repeat(5000), lines: "\n\t".repeat(5000) };
    const capped = capToolOutput(data, 2000);
    expect(JSON.stringify(capped).length).toBeLessThanOrEqual(2000);
  });

  it("never splits a surrogate pair", () => {
    const data = "😀".repeat(5000);
    for (const max of [1000, 1001, 1002, 1003]) {
      const capped = capToolOutput(data, max) as { partialJson: string };
      expect(JSON.stringify(capped).length).toBeLessThanOrEqual(max);
      expect(capped.partialJson).not.toMatch(/[\ud800-\udbff]$/);
    }
  });

  it("tells the model to narrow the request", () => {
    expect(TRUNCATION_NOTE).toMatch(/cut off/);
    expect(TRUNCATION_NOTE).toMatch(/smaller page size/);
    expect(TRUNCATION_NOTE).toMatch(/more specific query/);
  });
});

describe("humanizeToolSlug", () => {
  it.each([
    ["GMAIL_SEND_EMAIL", undefined, "Send email"],
    ["GMAIL_SEND_EMAIL", "Gmail", "Send email"],
    [
      "GOOGLEDOCS_CREATE_DOCUMENT_MARKDOWN",
      "Google Docs",
      "Create document markdown",
    ],
    ["GOOGLEDOCS_GET_DOCUMENT_BY_ID", "googledocs", "Get document by ID"],
    ["COMMERCE_LAYER_LIST_ORDERS", "commerce_layer", "List orders"],
    ["COMMERCE_LAYER_LIST_ORDERS", undefined, "Layer list orders"],
    ["GITHUB_GET_PR_URLS", "GitHub", "Get PR URLs"],
    ["SLACK_SEND_MESSAGE", "Notion", "Send message"],
    ["PING", undefined, "Ping"],
    ["", undefined, ""],
  ])("%s with %s → %s", (slug, toolkit, expected) => {
    expect(humanizeToolSlug(slug, toolkit)).toBe(expected);
  });
});
