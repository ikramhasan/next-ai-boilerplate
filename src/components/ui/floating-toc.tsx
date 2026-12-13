"use client";

import { mergeProps } from "@base-ui/react/merge-props";
import { Popover as PopoverPrimitive } from "@base-ui/react/popover";
import { useRender } from "@base-ui/react/use-render";
import { cn } from "cn";
import { type CSSProperties, createContext, use } from "react";

// HeroUI Pro Floating TOC: a column of short bars (one per section) that opens
// a floating list of the sections on hover or press. Bars are 16px wide, the
// active one 24px in the primary color, and each nesting level is 3px shorter.
// The panel sits 8px beside the bars, centered on them, and scales in from
// 0.96 (`motion-floating-toc`). Track the active section with
// `useActiveSection` from `@/hooks/use-active-section`.

type FloatingTocPlacement = "left" | "right";

interface FloatingTocContextValue {
  placement: FloatingTocPlacement;
  triggerMode: "hover" | "press";
  openDelay: number;
  closeDelay: number;
}

const FloatingTocContext = createContext<FloatingTocContextValue>({
  placement: "right",
  triggerMode: "hover",
  openDelay: 200,
  closeDelay: 300,
});

// Nesting depth as the CSS variable the bar and item widths/indents read.
function levelStyle(level: number | undefined, style?: CSSProperties) {
  if (level === undefined) return style;
  return { "--floating-toc-level": level, ...style } as CSSProperties;
}

function FloatingToc({
  placement = "right",
  triggerMode = "hover",
  openDelay = 200,
  closeDelay = 300,
  ...props
}: PopoverPrimitive.Root.Props & {
  /** Which side of the page the TOC sits on. The panel opens toward the page. */
  placement?: FloatingTocPlacement;
  /** Open the panel on hover (with delays) or only on press. */
  triggerMode?: "hover" | "press";
  /** Milliseconds of hover before the panel opens. */
  openDelay?: number;
  /** Milliseconds after the pointer leaves before the panel closes. */
  closeDelay?: number;
}) {
  return (
    <FloatingTocContext
      value={{ placement, triggerMode, openDelay, closeDelay }}
    >
      <PopoverPrimitive.Root data-slot="floating-toc" {...props} />
    </FloatingTocContext>
  );
}

function FloatingTocTrigger({
  className,
  ...props
}: PopoverPrimitive.Trigger.Props) {
  const { placement, triggerMode, openDelay, closeDelay } =
    use(FloatingTocContext);
  return (
    <PopoverPrimitive.Trigger
      data-slot="floating-toc-trigger"
      data-placement={placement}
      openOnHover={triggerMode === "hover"}
      delay={openDelay}
      closeDelay={closeDelay}
      className={cn(
        "group/floating-toc inline-flex flex-col items-end gap-(--floating-toc-bar-gap) rounded-lg p-1 outline-none [-webkit-tap-highlight-color:transparent] [--floating-toc-bar-active-width:24px] [--floating-toc-bar-gap:12px] [--floating-toc-bar-level-step:3px] [--floating-toc-bar-width:16px] focus-visible:focus-ring data-[placement=left]:items-start",
        className,
      )}
      {...props}
    />
  );
}

function FloatingTocBar({
  active = false,
  level,
  className,
  style,
  ...props
}: React.ComponentProps<"span"> & {
  /** Highlights the bar of the section in view. */
  active?: boolean;
  /** Nesting depth (1 = top level). Deeper levels draw shorter bars. */
  level?: number;
}) {
  return (
    <span
      data-slot="floating-toc-bar"
      data-active={active || undefined}
      style={levelStyle(level, style)}
      className={cn(
        "flex h-0.5 w-(--floating-toc-bar-active-width) items-center justify-end group-data-[placement=left]/floating-toc:justify-start",
        "after:block after:h-0.5 after:w-[calc(var(--floating-toc-bar-width)_-_(var(--floating-toc-level,1)_-_1)_*_var(--floating-toc-bar-level-step))] after:rounded-sm after:bg-border after:transition-[width,background-color] after:duration-150 motion-reduce:after:transition-none",
        "data-[active]:after:w-[calc(var(--floating-toc-bar-active-width)_-_(var(--floating-toc-level,1)_-_1)_*_var(--floating-toc-bar-level-step))] data-[active]:after:bg-primary",
        className,
      )}
      {...props}
    />
  );
}

function FloatingTocContent({
  className,
  side,
  sideOffset = 8,
  align = "center",
  alignOffset = 0,
  ...props
}: PopoverPrimitive.Popup.Props &
  Pick<
    PopoverPrimitive.Positioner.Props,
    "align" | "alignOffset" | "side" | "sideOffset"
  >) {
  const { placement } = use(FloatingTocContext);
  return (
    <PopoverPrimitive.Portal>
      <PopoverPrimitive.Positioner
        side={side ?? (placement === "right" ? "left" : "right")}
        sideOffset={sideOffset}
        align={align}
        alignOffset={alignOffset}
        className="isolate z-50"
      >
        <PopoverPrimitive.Popup
          data-slot="floating-toc-content"
          className={cn(
            "max-h-(--available-height) overflow-y-auto overscroll-contain rounded-2xl bg-overlay p-1.5 text-overlay-foreground shadow-overlay outline-none scrollbar-thin motion-floating-toc [--floating-toc-item-indent:0.75rem]",
            className,
          )}
          {...props}
        />
      </PopoverPrimitive.Positioner>
    </PopoverPrimitive.Portal>
  );
}

// A small uppercase heading above the items ("Contents").
function FloatingTocLabel({
  className,
  ...props
}: React.ComponentProps<"span">) {
  return (
    <span
      data-slot="floating-toc-label"
      className={cn(
        "mb-1 block px-3 py-1 text-[10px] font-semibold tracking-wider text-muted-foreground uppercase",
        className,
      )}
      {...props}
    />
  );
}

// A section entry. Renders a button; pass `render={<a href="#id" />}` for a
// plain anchor link.
function FloatingTocItem({
  active = false,
  level,
  className,
  style,
  render,
  ...props
}: useRender.ComponentProps<"button"> & {
  /** Highlights the section in view. */
  active?: boolean;
  /** Nesting depth (1 = top level). Deeper levels are indented. */
  level?: number;
}) {
  return useRender({
    defaultTagName: "button",
    props: mergeProps<"button">(
      {
        type: render ? undefined : "button",
        style: levelStyle(level, style),
        className: cn(
          "relative flex w-full items-center rounded-lg py-1.5 ps-[calc(0.75rem_+_(var(--floating-toc-level,1)_-_1)_*_var(--floating-toc-item-indent))] pe-3 text-start text-sm whitespace-nowrap text-muted-foreground outline-none select-none [-webkit-tap-highlight-color:transparent] hover:bg-default focus-visible:focus-ring active:bg-default-hover disabled:status-disabled aria-disabled:status-disabled data-[active]:text-primary",
          className,
        ),
      },
      props,
    ),
    render,
    state: {
      slot: "floating-toc-item",
      active: active || undefined,
    },
  });
}

export {
  FloatingToc,
  FloatingTocBar,
  FloatingTocContent,
  FloatingTocItem,
  FloatingTocLabel,
  FloatingTocTrigger,
};
