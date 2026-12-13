"use client";

import { PreviewCard as PreviewCardPrimitive } from "@base-ui/react/preview-card";
import { cn } from "cn";
import {
  OverlayArrowIcon,
  overlayArrowClassName,
} from "@/components/ui/popover";

// HeroUI Pro HoverCard: a 16px-radius overlay card (16px padding, up to 384px
// wide) above its trigger, 8px away. It opens 700ms after the pointer arrives
// and closes 300ms after it leaves, with a subtle zoom (`motion-hover-card`).

function HoverCard({ ...props }: PreviewCardPrimitive.Root.Props) {
  return <PreviewCardPrimitive.Root data-slot="hover-card" {...props} />;
}

function HoverCardTrigger({
  delay = 700,
  closeDelay = 300,
  ...props
}: PreviewCardPrimitive.Trigger.Props) {
  return (
    <PreviewCardPrimitive.Trigger
      data-slot="hover-card-trigger"
      delay={delay}
      closeDelay={closeDelay}
      {...props}
    />
  );
}

function HoverCardContent({
  className,
  side = "top",
  sideOffset = 8,
  align = "center",
  alignOffset = 0,
  showArrow = false,
  children,
  ...props
}: PreviewCardPrimitive.Popup.Props &
  Pick<
    PreviewCardPrimitive.Positioner.Props,
    "align" | "alignOffset" | "side" | "sideOffset"
  > & {
    showArrow?: boolean;
  }) {
  return (
    <PreviewCardPrimitive.Portal data-slot="hover-card-portal">
      <PreviewCardPrimitive.Positioner
        align={align}
        alignOffset={alignOffset}
        side={side}
        sideOffset={sideOffset}
        className="isolate z-50"
      >
        <PreviewCardPrimitive.Popup
          data-slot="hover-card-content"
          className={cn(
            "z-50 w-max max-w-sm rounded-2xl bg-overlay p-4 text-sm text-overlay-foreground shadow-overlay outline-hidden motion-hover-card",
            className,
          )}
          {...props}
        >
          {showArrow && (
            <PreviewCardPrimitive.Arrow
              data-slot="hover-card-arrow"
              className={overlayArrowClassName}
            >
              <OverlayArrowIcon />
            </PreviewCardPrimitive.Arrow>
          )}
          {children}
        </PreviewCardPrimitive.Popup>
      </PreviewCardPrimitive.Positioner>
    </PreviewCardPrimitive.Portal>
  );
}

export { HoverCard, HoverCardContent, HoverCardTrigger };
