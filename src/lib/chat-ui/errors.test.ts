import { createTranslator } from "next-intl";
import { describe, expect, it } from "vitest";
import { MESSAGES } from "@/i18n/messages";
import { chatErrorText, parseRequestError } from "./errors";

const t = createTranslator({
  locale: "en",
  messages: MESSAGES.en,
  namespace: "chat",
});

describe("parseRequestError", () => {
  it("reads the server's refusal", () => {
    const error = new Error(
      'Failed to fetch chat: 429 {"error":{"code":"rate-limited","kind":"rate-limited","reason":"rateLimited","message":"You are sending messages too quickly.","retryAfter":12}}',
    );
    expect(parseRequestError(error)).toEqual({
      kind: "rate-limited",
      code: "rate-limited",
      reason: "rateLimited",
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

describe("chatErrorText", () => {
  it("says the refusal's reason in the viewer's words, never the server's", () => {
    expect(
      chatErrorText(t, {
        kind: "context-length",
        reason: "attachmentsTooLarge",
      }),
    ).toBe(
      "This chat holds more files than the model can read at once, so start a new chat or send fewer or smaller files.",
    );
    expect(
      chatErrorText(
        t,
        parseRequestError(new Error("Failed to fetch chat: 502 <html>")),
      ),
    ).toBe("The server had a problem. Try again.");
  });

  it("falls back to the kind for a turn's failure or an unknown reason", () => {
    expect(chatErrorText(t, { kind: "overloaded" })).toBe(
      "Claude is overloaded at the moment. Try again shortly.",
    );
    expect(chatErrorText(t, { kind: "paused", reason: "fromTheFuture" })).toBe(
      "Chat is paused right now. Try again later.",
    );
  });

  it("speaks Bengali to a Bengali viewer", () => {
    const bn = createTranslator({
      locale: "bn",
      messages: MESSAGES.bn,
      namespace: "chat",
    });
    expect(chatErrorText(bn, { kind: "refused" })).toBe(
      MESSAGES.bn.chat.errors.refused,
    );
  });
});
