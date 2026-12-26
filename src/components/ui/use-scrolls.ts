"use client";

import * as React from "react";

/** Whether an element's content is larger than it is, along one axis. */
export function useScrolls(
  ref: React.RefObject<HTMLElement | null>,
  axis: "x" | "y",
): boolean {
  const [scrolls, setScrolls] = React.useState(false);
  React.useEffect(() => {
    const element = ref.current;
    if (!element) {
      return;
    }
    const observer = new ResizeObserver(() =>
      setScrolls(
        axis === "x"
          ? element.scrollWidth > element.clientWidth
          : element.scrollHeight > element.clientHeight,
      ),
    );
    observer.observe(element);
    for (const child of element.children) {
      observer.observe(child);
    }
    return () => observer.disconnect();
  }, [ref, axis]);
  return scrolls;
}
