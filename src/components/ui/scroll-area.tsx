"use client";

import { ScrollArea as ScrollAreaPrimitive } from "@base-ui/react/scroll-area";
import { cn } from "cn";
import type * as React from "react";

// HeroUI ScrollShadow on Base UI's scroll area: the content fades out at any
// edge that has more to scroll. Each fade grows from 0 to `size` px over the
// first `size` px of scroll (as HeroUI's scroll-driven fade does), using the
// overflow distances Base UI writes on the viewport. The scrollbar is HeroUI's
// thin themed one: a 6px thumb in a 10px lane, 15% foreground.
const fadeClass = {
  vertical: "scroll-shadow-y",
  horizontal: "scroll-shadow-x",
  both: "scroll-shadow-both",
} as const;

function ScrollArea({
  className,
  children,
  orientation = "vertical",
  size = 40,
  hideScrollBar = false,
  ...props
}: ScrollAreaPrimitive.Root.Props & {
  /** Which axes scroll and fade. */
  orientation?: "vertical" | "horizontal" | "both";
  /** Fade length in pixels. */
  size?: number;
  hideScrollBar?: boolean;
}) {
  return (
    <ScrollAreaPrimitive.Root
      data-slot="scroll-area"
      data-orientation={orientation}
      className={cn("relative", className)}
      {...props}
    >
      <ScrollAreaPrimitive.Viewport
        data-slot="scroll-area-viewport"
        style={{ "--scroll-shadow-size": `${size}px` } as React.CSSProperties}
        className={cn(
          "size-full rounded-[inherit] outline-none focus-visible:ring-2 focus-visible:ring-focus focus-visible:ring-inset",
          fadeClass[orientation],
        )}
      >
        {children}
      </ScrollAreaPrimitive.Viewport>
      {!hideScrollBar && orientation !== "horizontal" ? (
        <ScrollBar orientation="vertical" />
      ) : null}
      {!hideScrollBar && orientation !== "vertical" ? (
        <ScrollBar orientation="horizontal" />
      ) : null}
      <ScrollAreaPrimitive.Corner />
    </ScrollAreaPrimitive.Root>
  );
}

function ScrollBar({
  className,
  orientation = "vertical",
  ...props
}: ScrollAreaPrimitive.Scrollbar.Props) {
  return (
    <ScrollAreaPrimitive.Scrollbar
      data-slot="scroll-area-scrollbar"
      data-orientation={orientation}
      orientation={orientation}
      className={cn(
        "flex touch-none p-0.5 select-none data-horizontal:h-2.5 data-horizontal:flex-col data-vertical:h-full data-vertical:w-2.5",
        className,
      )}
      {...props}
    >
      <ScrollAreaPrimitive.Thumb
        data-slot="scroll-area-thumb"
        className="relative flex-1 rounded-full bg-(--scrollbar-thumb)"
      />
    </ScrollAreaPrimitive.Scrollbar>
  );
}

export { ScrollArea, ScrollBar };
