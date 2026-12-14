import { APICallError, RetryError } from "ai";
import { describe, expect, it } from "vitest";
import {
  isAbortError,
  mapChatError,
  parseRetryAfter,
  portableErrorMessage,
  publicError,
  refusalError,
  STOP_REASON,
  toPortableError,
} from "./errors";

function apiError(
  status: number | undefined,
  type: string,
  message: string,
  headers: Record<string, string> = {},
) {
  return new APICallError({
    message,
    url: "https://api.anthropic.com/v1/messages",
    requestBodyValues: {},
    statusCode: status,
    responseHeaders: headers,
    responseBody: JSON.stringify({ type: "error", error: { type, message } }),
    data: { type: "error", error: { type, message } },
  });
}

describe("mapChatError", () => {
  it("maps Anthropic API errors to the UI's kinds", () => {
    const cases: [unknown, string][] = [
      [apiError(429, "rate_limit_error", "Too many"), "rate-limited"],
      [apiError(529, "overloaded_error", "Overloaded"), "overloaded"],
      [apiError(500, "api_error", "Internal"), "overloaded"],
      [
        apiError(400, "invalid_request_error", "prompt is too long: 2 > 1"),
        "context-length",
      ],
      [
        apiError(
          400,
          "invalid_request_error",
          "Your credit balance is too low",
        ),
        "spend-limit",
      ],
      [apiError(402, "billing_error", "Billing"), "spend-limit"],
      [apiError(400, "invalid_request_error", "messages: bad"), "generic"],
      [new TypeError("fetch failed"), "network"],
    ];
    for (const [error, kind] of cases) {
      expect(mapChatError(error).kind).toBe(kind);
    }
  });

  it("reads the retry-after header of a rate limit", () => {
    const mapped = mapChatError(
      apiError(429, "rate_limit_error", "slow down", { "retry-after": "17" }),
    );
    expect(mapped).toMatchObject({ kind: "rate-limited", retryAfter: 17 });
  });

  it("unwraps a RetryError to its last attempt", () => {
    const last = apiError(529, "overloaded_error", "Overloaded");
    const error = new RetryError({
      message: "Failed after 3 attempts",
      reason: "maxRetriesExceeded",
      errors: [new Error("first"), last],
    });
    expect(mapChatError(error).kind).toBe("overloaded");
  });

  it("classifies an Anthropic stream error event", () => {
    expect(
      mapChatError({ type: "overloaded_error", message: "Overloaded" }).kind,
    ).toBe("overloaded");
  });

  it("falls back to the text when serialisation dropped the fields", () => {
    expect(
      mapChatError({ name: "AI_APICallError", message: "Overloaded" }).kind,
    ).toBe("overloaded");
    expect(
      mapChatError({ name: "AI_APICallError", message: "rate limit exceeded" })
        .kind,
    ).toBe("rate-limited");
  });

  it("never puts provider text in the user-facing message", () => {
    const mapped = mapChatError(
      apiError(400, "invalid_request_error", "secret internal detail"),
    );
    expect(mapped.message).not.toContain("secret");
    expect(mapped.detail).toContain("secret");
    expect(publicError(mapped)).toEqual({
      kind: "generic",
      message: mapped.message,
    });
  });
});

describe("toPortableError", () => {
  it("survives losing every field but the message", () => {
    const original = apiError(429, "rate_limit_error", "slow", {
      "retry-after": "30",
    });
    const portable = toPortableError(original) as Error;
    // What crossing a step boundary leaves of an error.
    const roundTripped = { name: portable.name, message: portable.message };
    expect(mapChatError(roundTripped)).toMatchObject({
      kind: "rate-limited",
      retryAfter: 30,
    });
  });

  it("carries an app check's kind out of a failed model step", () => {
    // `waitForActiveRun` fails a model call for lack of credits like this;
    // the runtime wraps it, and only name and message survive.
    const failed = {
      name: "FatalError",
      message: portableErrorMessage("out-of-credits", "Run wrun_1: none left"),
    };
    expect(mapChatError({ message: "step failed", cause: failed })).toEqual({
      kind: "out-of-credits",
      message:
        "Your credits ran out, so this answer stopped here. What it wrote so far is kept.",
      detail: "Run wrun_1: none left",
    });
    // Anthropic's own billing errors stay `spend-limit`.
    expect(mapChatError(apiError(402, "billing_error", "Billing")).kind).toBe(
      "spend-limit",
    );
  });

  it("leaves aborts alone", () => {
    const abort = new DOMException("Aborted", "AbortError");
    expect(toPortableError(abort)).toBe(abort);
    expect(isAbortError(abort)).toBe(true);
    expect(isAbortError(STOP_REASON)).toBe(true);
    expect(isAbortError(new Error("boom"))).toBe(false);
  });
});

describe("parseRetryAfter", () => {
  it("reads seconds, milliseconds and HTTP dates", () => {
    const now = Date.parse("2026-12-14T10:00:00Z");
    expect(parseRetryAfter({ retryAfter: "12" }, now)).toBe(12);
    expect(parseRetryAfter({ retryAfterMs: "1500" }, now)).toBe(2);
    expect(
      parseRetryAfter({ retryAfter: "Mon, 14 Dec 2026 10:01:00 GMT" }, now),
    ).toBe(60);
    expect(parseRetryAfter({ retryAfter: "soon" }, now)).toBeUndefined();
  });
});

it("reports refusals as their own kind", () => {
  expect(refusalError().kind).toBe("refused");
});
