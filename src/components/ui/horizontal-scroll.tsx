"use client";

import { cn } from "cn";
import * as React from "react";

/**
 * Scrolls sideways when its content is wider. Only then is it a tab stop, so
 * the arrow keys can scroll it in browsers that do not make scroll containers
 * focusable themselves (Safari).
 */
function HorizontalScroll({
  className,
  ...props
}: React.ComponentProps<"div">) {
  const ref = React.useRef<HTMLDivElement>(null);
  const [scrolls, setScrolls] = React.useState(false);
  React.useEffect(() => {
    const element = ref.current;
    if (!element) {
      return;
    }
    const observer = new ResizeObserver(() =>
      setScrolls(element.scrollWidth > element.clientWidth),
    );
    observer.observe(element);
    for (const child of element.children) {
      observer.observe(child);
    }
    return () => observer.disconnect();
  }, []);
  return (
    <div
      ref={ref}
      tabIndex={scrolls ? 0 : undefined}
      className={cn(
        "scrollbar-thin overflow-x-auto focus-visible:outline-2 focus-visible:outline-focus focus-visible:-outline-offset-2",
        className,
      )}
      {...props}
    />
  );
}

export { HorizontalScroll };
