import { type RefObject, useEffect, useState } from "react";

interface SectionPosition {
  id: string;
  /** Distance from the top of the scroll viewport to the section, in px. */
  top: number;
}

/**
 * The section being read: the last one whose top has scrolled to within
 * `offset` px of the viewport top. At the very end of the scroll range the last
 * section wins, so short closing sections can still become active.
 */
export function pickActiveSection(
  sections: readonly SectionPosition[],
  offset: number,
  atEnd: boolean,
): string | undefined {
  if (atEnd) {
    return sections.at(-1)?.id;
  }
  let active = sections[0]?.id;
  for (const section of sections) {
    if (section.top > offset) {
      break;
    }
    active = section.id;
  }
  return active;
}

/**
 * Scroll spy: tracks which of the elements with the given `ids` is in view,
 * inside `root` (a scroll container) or the window. Pass `ids` as a stable
 * array (a module constant or state), since a new array restarts tracking.
 */
export function useActiveSection(
  ids: readonly string[],
  {
    root,
    offset = 16,
  }: {
    /** The scroll container. Defaults to the window. */
    root?: RefObject<HTMLElement | null>;
    /** How far below the viewport top a section counts as reached, in px. */
    offset?: number;
  } = {},
): string | undefined {
  const [active, setActive] = useState(ids[0]);

  useEffect(() => {
    const container = root?.current ?? null;
    const scroller = container ?? document.documentElement;
    let frame = 0;

    const update = () => {
      frame = 0;
      const viewportTop = container?.getBoundingClientRect().top ?? 0;
      const sections: SectionPosition[] = [];
      for (const id of ids) {
        const element = document.getElementById(id);
        if (element) {
          sections.push({
            id,
            top: element.getBoundingClientRect().top - viewportTop,
          });
        }
      }
      const atEnd =
        scroller.scrollHeight > scroller.clientHeight &&
        Math.ceil(scroller.scrollTop + scroller.clientHeight) >=
          scroller.scrollHeight;
      setActive(pickActiveSection(sections, offset, atEnd));
    };

    const schedule = () => {
      if (!frame) {
        frame = requestAnimationFrame(update);
      }
    };

    update();
    const target = container ?? window;
    target.addEventListener("scroll", schedule, { passive: true });
    window.addEventListener("resize", schedule);
    return () => {
      cancelAnimationFrame(frame);
      target.removeEventListener("scroll", schedule);
      window.removeEventListener("resize", schedule);
    };
  }, [ids, root, offset]);

  return active;
}
