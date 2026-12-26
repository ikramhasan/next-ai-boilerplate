"use client";

import { cn } from "cn";
import * as React from "react";
import { useScrolls } from "./use-scrolls";

/** `HorizontalScroll` for content that is taller than its place. */
function VerticalScroll({ className, ...props }: React.ComponentProps<"div">) {
  const ref = React.useRef<HTMLDivElement>(null);
  const scrolls = useScrolls(ref, "y");
  return (
    <div
      ref={ref}
      tabIndex={scrolls ? 0 : undefined}
      className={cn(
        "overflow-y-auto rounded-sm outline-none focus-visible:focus-ring",
        className,
      )}
      {...props}
    />
  );
}

export { VerticalScroll };
