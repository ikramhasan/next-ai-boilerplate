import { describe, expect, it } from "vitest";
import { parseRequestError } from "./errors";

describe("parseRequestError", () => {
  it("reads the server's refusal", () => {
    const error = new Error(
      'Failed to fetch chat: 429 {"error":{"code":"rate-limited","kind":"rate-limited","message":"You are sending messages too quickly.","retryAfter":12}}',
    );
    expect(parseRequestError(error)).toEqual({
      kind: "rate-limited",
      code: "rate-limited",
      message: "You are sending messages too quickly.",
      retryAfter: 12,
      status: 429,
    });
  });

  it("maps a 5xx page that isn't ours", () => {
    expect(
      parseRequestError(new Error("Failed to fetch chat: 502 <html>bad</html>"))
        .kind,
    ).toBe("overloaded");
  });

  it("calls a dropped connection a network error", () => {
    expect(parseRequestError(new TypeError("Failed to fetch")).kind).toBe(
      "network",
    );
  });

  it("ignores an unknown kind", () => {
    const error = new Error(
      'Failed to fetch chat: 400 {"error":{"code":"x","kind":"weird","message":"No."}}',
    );
    expect(parseRequestError(error).kind).toBe("generic");
  });
});
