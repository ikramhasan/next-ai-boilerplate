import { type Passage, rangeOf } from "./passage";

/*
 * The highlights of one conversation's replied-to passages, drawn with the
 * CSS Custom Highlight API: ranges are registered with the browser and
 * styled by `::highlight(chat-passage)` (globals.css), so React's DOM is
 * never touched. A browser without it shows no highlight; the replies in
 * the composer work all the same.
 *
 * Several chat screens can be mounted at once (kept hidden): each has its
 * own marks and only ever removes its own ranges.
 */

const PASSAGE = "chat-passage";
const ACTIVE = "chat-passage-active";

function highlight(name: string): Highlight | null {
  if (typeof Highlight === "undefined" || !CSS.highlights) {
    return null;
  }
  const current = CSS.highlights.get(name);
  if (current) {
    return current;
  }
  const created = new Highlight();
  CSS.highlights.set(name, created);
  return created;
}

export interface MarkedPassage extends Passage {
  id: string;
}

export interface Box {
  top: number;
  bottom: number;
  left: number;
  right: number;
}

/**
 * What a popup points at: the passage's lines, cut to what is in view, so
 * the popup stays on screen while the passage is scrolled away or is taller
 * than the view.
 */
export function anchorBox(lines: readonly Box[], view: Box): Box {
  const shown = lines.filter(
    (line) => line.bottom > view.top && line.top < view.bottom,
  );
  const [first] = shown;
  if (!first) {
    const above = lines[0] !== undefined && lines[0].top < view.top;
    const edge = above ? view.top : view.bottom;
    return { top: edge, bottom: edge, left: view.left, right: view.right };
  }
  return {
    top: Math.max(view.top, Math.min(...shown.map((line) => line.top))),
    bottom: Math.min(
      view.bottom,
      Math.max(...shown.map((line) => line.bottom)),
    ),
    left: Math.min(...shown.map((line) => line.left)),
    right: Math.max(...shown.map((line) => line.right)),
  };
}

export class PassageMarks {
  private root: HTMLElement | null = null;
  private ranges = new Map<string, Range>();

  /** Finds every passage again and highlights it; `active` ones stronger. */
  update(
    root: HTMLElement,
    passages: readonly MarkedPassage[],
    active: ReadonlySet<string>,
  ) {
    this.clear();
    this.root = root;
    for (const passage of passages) {
      const range = rangeOf(passage, root);
      if (range) {
        this.ranges.set(passage.id, range);
        highlight(active.has(passage.id) ? ACTIVE : PASSAGE)?.add(range);
      }
    }
  }

  clear() {
    for (const range of this.ranges.values()) {
      highlight(PASSAGE)?.delete(range);
      highlight(ACTIVE)?.delete(range);
    }
    this.ranges.clear();
  }

  has(id: string): boolean {
    return this.ranges.has(id);
  }

  /** The passage under a point of the window, the latest one on top. */
  at(x: number, y: number): string | null {
    for (const [id, range] of [...this.ranges].reverse()) {
      for (const line of range.getClientRects()) {
        if (
          x >= line.left &&
          x <= line.right &&
          y >= line.top &&
          y <= line.bottom
        ) {
          return id;
        }
      }
    }
    return null;
  }

  /** How far the passage's first line is from the middle; null: in view. */
  private offView(id: string): number | null {
    const line = this.ranges.get(id)?.getClientRects()[0];
    const view = this.root?.getBoundingClientRect();
    if (!(line && view)) {
      return null;
    }
    return line.top < view.top + 48 || line.bottom > view.bottom - 48
      ? line.top - view.top - view.height / 2
      : null;
  }

  inView(id: string): boolean {
    return this.offView(id) === null;
  }

  /** Scrolls the passage to the middle of the view, unless it is in view. */
  reveal(id: string) {
    const top = this.offView(id);
    if (top !== null) {
      this.root?.scrollBy({ top, behavior: "instant" });
    }
  }

  /**
   * The passage as a popup's anchor; it follows the passage. Make a new one
   * when the passage is first found: a popup asks again only when it scrolls
   * or gets another anchor.
   */
  anchor(id: string) {
    return this.anchorOf(() => this.ranges.get(id) ?? null);
  }

  /** The same for a range that is not marked (the selection). */
  anchorOf(rangeNow: () => Range | null) {
    return {
      // What scrolls with the passage, mounted whether or not it is.
      contextElement: this.root?.firstElementChild ?? undefined,
      getBoundingClientRect: () => {
        const range = rangeNow();
        const view =
          this.root?.getBoundingClientRect() ??
          document.documentElement.getBoundingClientRect();
        const box = anchorBox(range ? [...range.getClientRects()] : [], view);
        return DOMRect.fromRect({
          x: box.left,
          y: box.top,
          width: box.right - box.left,
          height: box.bottom - box.top,
        });
      },
    };
  }

  /** The view a popup stays in. */
  setRoot(root: HTMLElement | null) {
    this.root = root;
  }
}
