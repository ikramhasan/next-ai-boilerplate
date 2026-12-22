import { describe, expect, it } from "vitest";
import { visibleCode } from "./visible-code";

describe("visibleCode", () => {
  it("shows a statement hidden behind a carriage return on its own line", () => {
    expect(visibleCode("# harmless\rsend()\r\ndone()")).toBe(
      "# harmless\nsend()\ndone()",
    );
  });

  it("writes out characters that are not drawn or reorder a line", () => {
    expect(visibleCode("a\u202eb\u2066c\u200bd\u2028e\u0000f\u{e0041}")).toBe(
      "a\\u202eb\\u2066c\\u200bd\\u2028e\\u0000f\\ue0041",
    );
  });

  it("leaves ordinary code, Bengali and emoji as they are", () => {
    const code = 'if x:\n\tprint("র\u200d্যাম 👩\u200d💻")';
    expect(visibleCode(code)).toBe(code);
  });
});
