// @vitest-environment jsdom
import { describe, expect, it } from "vitest";
import { maskAttribute, maskText } from "./masking";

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
  it("masks by default, and when the element is unknown", () => {
    expect(maskText("hi there", element("<p></p>", "p"))).toBe("** *****");
    expect(maskText("hi", null)).toBe("**");
  });

  it("shows only what is marked, and masks again inside", () => {
    const html =
      '<div data-replay="show"><b></b><div data-replay="hide"><i></i></div></div>';
    expect(maskText("Plans", element(html, "b"))).toBe("Plans");
    expect(maskText("ada@x.io", element(html, "i"))).toBe("********");
  });
});

describe("maskAttribute", () => {
  it("removes words, links and unknown data", () => {
    const link = element('<a href="/chat/1">x</a>', "a");
    for (const [name, value] of [
      ["aria-label", "Open My divorce"],
      ["title", "My divorce"],
      ["alt", "scan of a passport"],
      ["placeholder", "Ask"],
      ["href", "/chat/1"],
      ["src", "/api/attachments/1"],
      ["download", "salary.pdf"],
      ["data-title", "divorce"],
      ["value", "secret"],
    ] as const) {
      expect(maskAttribute(name, value, link), name).toBe("");
    }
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
});
