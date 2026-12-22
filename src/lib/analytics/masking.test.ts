// @vitest-environment jsdom
import { describe, expect, it } from "vitest";
import { maskAttribute, maskInput, maskText } from "./masking";

function element(html: string, selector: string): Element {
  const root = document.createElement("div");
  root.innerHTML = html;
  const found = root.querySelector(selector);
  if (!found) {
    throw new Error(selector);
  }
  return found;
}

describe("maskText", () => {
  it("is readable, and masked when the element is unknown", () => {
    expect(maskText("hi there", element("<p></p>", "p"))).toBe("hi there");
    expect(maskText("hi there", null)).toBe("** *****");
  });

  it("masks inside what is marked hidden", () => {
    const html = '<ul data-replay="hide"><li></li></ul>';
    expect(maskText("a1b2-c3d4", element(html, "li"))).toBe("*********");
  });

  it("takes out keys and tokens wherever they are written", () => {
    const p = element("<p></p>", "p");
    expect(maskText("use sk-ant-abcdefgh1234 now", p)).toBe("use [key] now");
    expect(maskText("Bearer abc.def", p)).toBe("Bearer [key]");
  });
});

describe("maskText in highlighted code", () => {
  const code = (...lines: string[][]) =>
    element(
      `<pre><code>${lines
        .map(
          (tokens) =>
            `<span>${tokens.map((token) => `<i>${token}</i>`).join("")}</span>`,
        )
        .join("")}</code></pre>`,
      "code",
    );

  it("masks a line whose key is split across elements, and only it", () => {
    const block = code(["x=sk", "-ant-", "abcdefgh1234"], ["print", "(x)"]);
    const shown = [...block.querySelectorAll("i")].map((token) =>
      maskText(token.textContent ?? "", token),
    );
    expect(shown).toEqual(["****", "*****", "************", "print", "(x)"]);
  });

  it("masks a line of an encoded key", () => {
    const line = "MIIEvQIBADANBgkqhkiG9w0BAQEFAASCBKcwggSjAgEAAoIBAQC7VJTUt9Us";
    const token = code([line]).querySelector("i");
    expect(maskText(line, token)).toBe("*".repeat(line.length));
  });
});

describe("maskInput", () => {
  it("shows what is typed, except passwords and codes", () => {
    for (const html of [
      '<input type="text">',
      '<input type="email" autocomplete="email">',
      "<textarea></textarea>",
    ]) {
      const field = element(html, "input, textarea");
      expect(maskInput("ada l", field), html).toBe("ada l");
    }
    for (const html of [
      '<input type="password">',
      '<input type="text" data-rr-is-password="true">',
      '<input type="text" autocomplete="current-password webauthn">',
      '<input type="text" autocomplete="one-time-code">',
      '<input type="text" data-replay="hide">',
      '<input type="hidden">',
    ]) {
      expect(maskInput("ada l", element(html, "input")), html).toBe("*****");
    }
    expect(maskInput("ada l", null)).toBe("*****");
  });
});

describe("maskAttribute", () => {
  it("keeps words and states", () => {
    const button = element("<button></button>", "button");
    for (const [name, value] of [
      ["aria-label", "Open My trip"],
      ["title", "My trip"],
      ["placeholder", "Ask"],
      ["data-variant", "destructive-soft"],
    ] as const) {
      expect(maskAttribute(name, value, button), name).toBe(value);
    }
  });

  it("keeps a secret field's state, which styles it, and no words", () => {
    const field = element('<input data-replay="hide">', "input");
    for (const [name, value] of [
      ["data-slot", "input"],
      ["data-filled", "true"],
      ["aria-invalid", "true"],
    ] as const) {
      expect(maskAttribute(name, value, field), name).toBe(value);
    }
    expect(maskAttribute("data-code", "1234", field)).toBe("****");
    expect(maskAttribute("aria-label", "Key 9", field)).toBe("*** *");
  });

  it("removes addresses, and what is typed into a secret field", () => {
    const link = element('<a href="/chat/1">x</a>', "a");
    for (const [name, value] of [
      ["href", "/reset-password?token=1"],
      ["src", "/api/attachments/1"],
      ["data-url", "https://example.com/?key=1"],
      ["action", "?token=1"],
    ] as const) {
      expect(maskAttribute(name, value, link), name).toBe("");
    }
    const password = element('<input type="password">', "input");
    expect(maskAttribute("value", "secret", password)).toBe("******");
  });

  it("keeps what draws the page", () => {
    const sheet = element('<link href="/a.css">', "link");
    expect(maskAttribute("href", "/a.css", sheet)).toBe("/a.css");
    const div = element("<div></div>", "div");
    expect(maskAttribute("class", "flex p-2", div)).toBe("flex p-2");
    expect(maskAttribute("viewBox", "0 0 24 24", div)).toBe("0 0 24 24");
    expect(maskAttribute("data-state", "open", div)).toBe("open");
    expect(maskAttribute("aria-hidden", "true", div)).toBe("true");
  });

  it("keeps the CSS the recorder inlines, on stylesheets only", () => {
    const css = ".flex{display:flex}";
    const sheet = element('<link href="/a.css">', "link");
    const style = element("<style></style>", "style");
    expect(maskAttribute("_cssText", css, sheet)).toBe(css);
    expect(maskAttribute("_cssText", css, style)).toBe(css);
    expect(maskAttribute("_cssText", css, element("<p></p>", "p"))).toBe("");
  });

  it("keeps the box of a blocked element, never what is in it", () => {
    const img = element("<img>", "img");
    expect(maskAttribute("rr_width", "120px", img)).toBe("120px");
    expect(maskAttribute("rr_height", "80.5px", img)).toBe("80.5px");
    expect(maskAttribute("rr_dataURL", "data:image/webp;base64,x", img)).toBe(
      "",
    );
    expect(maskAttribute("rr_src", "/api/attachments/1", img)).toBe("");
  });
});
