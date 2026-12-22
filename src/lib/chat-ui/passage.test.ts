// @vitest-environment jsdom
import { beforeEach, describe, expect, it } from "vitest";
import { passageOf, rangeOf } from "./passage";

let root: HTMLElement;

beforeEach(() => {
  // jsdom has no CSS object.
  globalThis.CSS ??= { escape: (value: string) => value } as typeof CSS;
  document.body.innerHTML = `<main>
    <div data-message-id="q"><div data-quotable="text">Is it
  full?</div></div>
    <div data-message-id="a"><button>Searched the web</button><div data-quotable="markdown"><p>An erased cell <strong>reads</strong> as a
one.</p>
<ul>
<li>first</li>
<li>second</li>
</ul><div data-slot="code-block"><div data-slot="code-block-header">BASH<button>Copy</button></div><pre><code><span data-slot="code-block-line"><span>a  b</span></span><span data-slot="code-block-line"><span>c</span></span></code></pre></div><table><tbody><tr><td>x</td><td>y</td></tr><tr><td>z</td><td>w</td></tr></tbody></table><p>So <span class="katex"><math><mi>e</mi><annotation>e^2</annotation></math><span aria-hidden="true">e2</span></span> it is. A cell reads.</p></div><footer>Copy</footer></div>
  </main>`;
  root = document.querySelector("main") as HTMLElement;
});

function textNode(value: string): Text {
  const walker = document.createTreeWalker(root, NodeFilter.SHOW_TEXT);
  while (walker.nextNode()) {
    const node = walker.currentNode as Text;
    if (node.data.includes(value)) {
      return node;
    }
  }
  throw new Error(`No text ${value}`);
}

/** From the start of `from` to the end of `to`. */
function select(from: string, to: string): Range {
  const range = document.createRange();
  const start = textNode(from);
  const end = textNode(to);
  range.setStart(start, start.data.indexOf(from));
  range.setEnd(end, end.data.indexOf(to) + to.length);
  return range;
}

describe("passageOf", () => {
  it("quotes words across inline elements, and finds them again", () => {
    const passage = passageOf(select("erased", "one."), root);
    expect(passage).toMatchObject({
      messageId: "a",
      quote: "erased cell reads as a one.",
    });
    expect(passage && rangeOf(passage, root)?.toString()).toBe(
      "erased cell reads as a\none.",
    );
  });

  it("lays out paragraphs, lists, code, tables and formulas, without controls", () => {
    expect(passageOf(select("An erased", "it is."), root)?.quote).toBe(
      "An erased cell reads as a one.\n\nfirst\nsecond\n\na  b\nc\n\nx | y\nz | w\n\nSo $e^2$ it is.",
    );
  });

  it("keeps the user's own line breaks", () => {
    expect(passageOf(select("Is it", "full?"), root)?.quote).toBe(
      "Is it\n  full?",
    );
  });

  it("cuts a selection that runs past the words, blanks included", () => {
    const range = select("second", "second");
    range.setStart(textNode("first"), 5);
    expect(passageOf(range, root)?.quote).toBe("second");
    const footer = select("it is.", "it is.");
    footer.setEnd(root.querySelector("footer") as HTMLElement, 1);
    expect(passageOf(footer, root)?.quote).toBe("it is. A cell reads.");
  });

  it("refuses two messages, no words, and anything outside", () => {
    expect(passageOf(select("full?", "erased"), root)).toBeNull();
    expect(passageOf(select("Searched", "web"), root)).toBeNull();
    const collapsed = select("first", "first");
    collapsed.collapse();
    expect(passageOf(collapsed, root)).toBeNull();
    const outside = document.createElement("section");
    expect(passageOf(select("first", "first"), outside)).toBeNull();
  });
});

describe("rangeOf", () => {
  it("follows the words when text is added before them, to the nearest match", () => {
    const passage = passageOf(select("cell reads", "cell reads"), root);
    expect(passage).not.toBeNull();
    if (!passage) {
      return;
    }
    textNode("An erased").data = "Well then. An erased ";
    const range = rangeOf(passage, root);
    expect(range?.toString()).toBe("cell reads");
    expect(range?.startContainer).toBe(textNode("A cell reads"));
  });

  it("is null when the message or its words are gone", () => {
    const passage = { messageId: "a", start: 0, raw: "not here" };
    expect(rangeOf(passage, root)).toBeNull();
    expect(rangeOf({ ...passage, messageId: "gone" }, root)).toBeNull();
  });
});
