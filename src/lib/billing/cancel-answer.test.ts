import { describe, expect, it } from "vitest";
import { cancelAnswerSchema, MAX_CANCEL_COMMENT_CHARS } from "./cancel-answer";

const read = (input: unknown) => cancelAnswerSchema.parse(input);

describe("a cancellation's answer", () => {
  it("keeps the known options once each, and the trimmed text", () => {
    expect(
      read({
        reasons: ["quality", "price", "price"],
        comment: "  Too slow\n",
      }),
    ).toEqual({ reasons: ["price", "quality"], comment: "Too slow" });
  });

  it("is no answer, never an error, for anything else", () => {
    const none = { reasons: [], comment: null };
    for (const input of [
      undefined,
      null,
      "price",
      [],
      {},
      { reasons: "price", comment: 7 },
      { reasons: ["nope", 1, null], comment: " \n\0 " },
    ]) {
      expect(read(input)).toEqual(none);
    }
  });

  it("keeps each half when the other is unreadable", () => {
    expect(read({ reasons: ["price", "nope"], comment: {} })).toEqual({
      reasons: ["price"],
      comment: null,
    });
    expect(read({ reasons: 1, comment: "Bye" })).toEqual({
      reasons: [],
      comment: "Bye",
    });
  });

  it("cuts a long text instead of refusing it", () => {
    expect(read({ comment: "a".repeat(5000) }).comment).toHaveLength(
      MAX_CANCEL_COMMENT_CHARS,
    );
  });
});
