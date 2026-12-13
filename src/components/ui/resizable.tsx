"use client";

import { cva, type VariantProps } from "class-variance-authority";
import { cn } from "cn";
import * as ResizablePrimitive from "react-resizable-panels";

function ResizablePanelGroup({
  className,
  ...props
}: ResizablePrimitive.GroupProps) {
  return (
    <ResizablePrimitive.Group
      data-slot="resizable-panel-group"
      className={cn(
        "flex h-full w-full min-w-0 aria-[orientation=vertical]:flex-col",
        className,
      )}
      {...props}
    />
  );
}

function ResizablePanel({ ...props }: ResizablePrimitive.PanelProps) {
  return <ResizablePrimitive.Panel data-slot="resizable-panel" {...props} />;
}

// HeroUI Pro resizable handle: a 1px separator-colored line with an 8px
// invisible hit area. Hover lifts it to separator-secondary, dragging tints it
// primary-soft (120ms). `aria-orientation=horizontal` means a vertical group.
const resizableHandleVariants = cva(
  "group/handle relative flex flex-none touch-none items-center justify-center bg-(--handle-color) outline-none select-none no-highlight [transition:background-color_120ms_ease] before:absolute before:inset-y-0 before:-left-[3.5px] before:w-2 hover:bg-separator-secondary focus-visible:focus-ring data-[separator=active]:bg-primary-soft data-[separator=hover]:bg-separator-secondary data-disabled:status-disabled data-[separator=disabled]:status-disabled motion-reduce:transition-none aria-[orientation=horizontal]:h-px aria-[orientation=horizontal]:w-full aria-[orientation=horizontal]:cursor-row-resize aria-[orientation=horizontal]:before:inset-x-0 aria-[orientation=horizontal]:before:inset-y-auto aria-[orientation=horizontal]:before:-top-[3.5px] aria-[orientation=horizontal]:before:left-0 aria-[orientation=horizontal]:before:h-2 aria-[orientation=horizontal]:before:w-full aria-[orientation=vertical]:w-px aria-[orientation=vertical]:cursor-col-resize",
  {
    variants: {
      variant: {
        primary: "[--handle-color:var(--separator)]",
        secondary: "[--handle-color:var(--separator-secondary)]",
        tertiary: "[--handle-color:var(--separator-tertiary)]",
      },
      type: {
        line: "",
        drag: "",
        pill: "",
        // A floating grip with no line.
        handle: "bg-transparent!",
      },
    },
    defaultVariants: {
      variant: "primary",
      type: "line",
    },
  },
);

// 6×32 pill (rotated for vertical groups); darkens on hover and drag.
const pillIndicatorClassName =
  "pointer-events-none absolute top-1/2 left-1/2 z-10 h-8 w-1.5 -translate-1/2 rounded-full bg-default [transition:background-color_120ms_ease,transform_120ms_ease] group-hover/handle:bg-default-hover group-active/handle:bg-default-hover group-data-[separator=active]/handle:bg-default-hover group-data-[separator=hover]/handle:bg-default-hover motion-reduce:transition-none group-aria-[orientation=horizontal]/handle:h-1.5 group-aria-[orientation=horizontal]/handle:w-8";

// 13×20 chip with a six-dot grip; turns to foreground on hover.
const dragIndicatorClassName =
  "pointer-events-none absolute top-1/2 left-1/2 z-10 inline-flex h-5 w-[13px] -translate-1/2 items-center justify-center rounded-sm bg-default text-muted-foreground [transition:background-color_120ms_ease,color_120ms_ease] group-hover/handle:bg-default-hover group-hover/handle:text-foreground group-data-[separator=hover]/handle:bg-default-hover group-data-[separator=hover]/handle:text-foreground motion-reduce:transition-none group-aria-[orientation=horizontal]/handle:h-[13px] group-aria-[orientation=horizontal]/handle:w-5 group-aria-[orientation=horizontal]/handle:[&>svg]:rotate-90";

function ResizableHandle({
  withHandle,
  variant = "primary",
  type = "line",
  className,
  ...props
}: ResizablePrimitive.SeparatorProps &
  VariantProps<typeof resizableHandleVariants> & {
    /** Shows a grip on the line (HeroUI's `withIndicator`). */
    withHandle?: boolean;
  }) {
  const indicator =
    type === "drag" ? "drag" : type === "line" && !withHandle ? null : "pill";

  return (
    <ResizablePrimitive.Separator
      data-slot="resizable-handle"
      data-type={type}
      data-variant={variant}
      className={cn(resizableHandleVariants({ variant, type }), className)}
      {...props}
    >
      {indicator === "pill" && (
        <div
          aria-hidden="true"
          data-slot="resizable-handle-indicator"
          className={pillIndicatorClassName}
        />
      )}
      {indicator === "drag" && (
        <div
          aria-hidden="true"
          data-slot="resizable-handle-indicator"
          className={dragIndicatorClassName}
        >
          <svg
            viewBox="0 0 16 16"
            fill="currentColor"
            className="size-2.5"
            aria-hidden="true"
          >
            <path
              fillRule="evenodd"
              clipRule="evenodd"
              d="M7 3a1.5 1.5 0 1 1-3 0 1.5 1.5 0 0 1 3 0M5.5 9.5a1.5 1.5 0 1 0 0-3 1.5 1.5 0 0 0 0 3m5 0a1.5 1.5 0 1 0 0-3 1.5 1.5 0 0 0 0 3m0-5a1.5 1.5 0 1 0 0-3 1.5 1.5 0 0 0 0 3M7 13a1.5 1.5 0 1 1-3 0 1.5 1.5 0 0 1 3 0m3.5 1.5a1.5 1.5 0 1 0 0-3 1.5 1.5 0 0 0 0 3"
            />
          </svg>
        </div>
      )}
    </ResizablePrimitive.Separator>
  );
}

export { ResizableHandle, ResizablePanel, ResizablePanelGroup };
