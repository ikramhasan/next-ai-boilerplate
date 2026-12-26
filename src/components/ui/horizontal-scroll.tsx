"use client";

import { cn } from "cn";
import * as React from "react";
import { useScrolls } from "./use-scrolls";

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
  const scrolls = useScrolls(ref, "x");
  return (
    <div
      ref={ref}
      tabIndex={scrolls ? 0 : undefined}
      className={cn(
        "scrollbar-thin overflow-x-auto rounded-sm outline-none focus-visible:focus-ring",
        className,
      )}
      {...props}
    />
  );
}

export { HorizontalScroll };
