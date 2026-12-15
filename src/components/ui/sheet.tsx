"use client";

import { Dialog as SheetPrimitive } from "@base-ui/react/dialog";
import { cva, type VariantProps } from "class-variance-authority";
import { cn } from "cn";
import { useTranslations } from "next-intl";
import type * as React from "react";
import {
  DialogCloseIcon,
  dialogCloseButtonClassName,
} from "@/components/ui/dialog";

// HeroUI Drawer: an overlay panel docked to one edge. It slides in over 250ms
// and out over 200ms on HeroUI's fluid curve (`motion-drawer`), while the
// backdrop fades on the same timing. Side panels are 320px (384px from `sm`);
// top and bottom panels are full width with 16px inner corners.

function Sheet({ ...props }: SheetPrimitive.Root.Props) {
  return <SheetPrimitive.Root data-slot="sheet" {...props} />;
}

function SheetTrigger({ ...props }: SheetPrimitive.Trigger.Props) {
  return <SheetPrimitive.Trigger data-slot="sheet-trigger" {...props} />;
}

function SheetClose({ ...props }: SheetPrimitive.Close.Props) {
  return <SheetPrimitive.Close data-slot="sheet-close" {...props} />;
}

function SheetPortal({ ...props }: SheetPrimitive.Portal.Props) {
  return <SheetPrimitive.Portal data-slot="sheet-portal" {...props} />;
}

const sheetOverlayVariants = cva(
  "fixed inset-0 z-50 opacity-100 [transition:opacity_250ms_var(--ease-out-fluid)] data-ending-style:pointer-events-none data-ending-style:opacity-0 data-ending-style:duration-200 data-starting-style:opacity-0 motion-reduce:transition-none",
  {
    variants: {
      variant: {
        opaque: "bg-backdrop",
        blur: "bg-backdrop backdrop-blur-md",
        transparent: "bg-transparent",
      },
    },
    defaultVariants: {
      variant: "opaque",
    },
  },
);

function SheetOverlay({
  className,
  variant = "opaque",
  ...props
}: SheetPrimitive.Backdrop.Props & VariantProps<typeof sheetOverlayVariants>) {
  return (
    <SheetPrimitive.Backdrop
      data-slot="sheet-overlay"
      data-variant={variant}
      className={cn(sheetOverlayVariants({ variant }), className)}
      {...props}
    />
  );
}

function SheetContent({
  className,
  children,
  side = "right",
  showCloseButton = true,
  backdrop = "opaque",
  ...props
}: SheetPrimitive.Popup.Props & {
  side?: "top" | "right" | "bottom" | "left";
  showCloseButton?: boolean;
  backdrop?: VariantProps<typeof sheetOverlayVariants>["variant"];
}) {
  const t = useTranslations("common.actions");
  return (
    <SheetPortal>
      <SheetOverlay variant={backdrop} />
      <SheetPrimitive.Popup
        data-slot="sheet-content"
        data-side={side}
        className={cn(
          "fixed z-50 flex flex-col gap-5 bg-overlay p-6 text-sm text-overlay-foreground shadow-overlay outline-none motion-drawer",
          "data-[side=bottom]:inset-x-0 data-[side=bottom]:bottom-0 data-[side=bottom]:max-h-[85vh] data-[side=bottom]:rounded-t-2xl",
          "data-[side=top]:inset-x-0 data-[side=top]:top-0 data-[side=top]:max-h-[85vh] data-[side=top]:rounded-b-2xl",
          "data-[side=left]:inset-y-0 data-[side=left]:left-0 data-[side=right]:inset-y-0 data-[side=right]:right-0",
          // Width lives in a variable so a `w-*` className replaces it at every breakpoint.
          "w-(--sheet-width) [--sheet-width:20rem] data-[side=bottom]:[--sheet-width:100%] data-[side=left]:max-w-[85vw] data-[side=right]:max-w-[85vw] data-[side=top]:[--sheet-width:100%] sm:[--sheet-width:24rem]",
          className,
        )}
        {...props}
      >
        {showCloseButton && (
          <SheetPrimitive.Close
            data-slot="sheet-close"
            aria-label={t("close")}
            className={dialogCloseButtonClassName}
          >
            <DialogCloseIcon />
          </SheetPrimitive.Close>
        )}
        {children}
      </SheetPrimitive.Popup>
    </SheetPortal>
  );
}

function SheetHeader({ className, ...props }: React.ComponentProps<"div">) {
  return (
    <div
      data-slot="sheet-header"
      className={cn("flex flex-col gap-3", className)}
      {...props}
    />
  );
}

// HeroUI Drawer.Body: fills the panel and scrolls; 8px below the header.
function SheetBody({ className, ...props }: React.ComponentProps<"div">) {
  return (
    <div
      data-slot="sheet-body"
      className={cn(
        "-mx-[3px] min-h-0 flex-1 overflow-y-auto overscroll-contain p-[3px] text-sm leading-[1.43] text-muted-foreground scrollbar-thin [[data-slot=sheet-header]+&]:-mt-3",
        className,
      )}
      {...props}
    />
  );
}

function SheetFooter({ className, ...props }: React.ComponentProps<"div">) {
  return (
    <div
      data-slot="sheet-footer"
      className={cn(
        "mt-auto flex flex-row flex-wrap items-center justify-end gap-2",
        className,
      )}
      {...props}
    />
  );
}

function SheetTitle({ className, ...props }: SheetPrimitive.Title.Props) {
  return (
    <SheetPrimitive.Title
      data-slot="sheet-title"
      className={cn(
        "align-middle font-heading text-base font-medium text-foreground",
        className,
      )}
      {...props}
    />
  );
}

function SheetDescription({
  className,
  ...props
}: SheetPrimitive.Description.Props) {
  return (
    <SheetPrimitive.Description
      data-slot="sheet-description"
      className={cn("text-sm leading-5 text-muted-foreground", className)}
      {...props}
    />
  );
}

export {
  Sheet,
  SheetBody,
  SheetClose,
  SheetContent,
  SheetDescription,
  SheetFooter,
  SheetHeader,
  SheetTitle,
  SheetTrigger,
};
