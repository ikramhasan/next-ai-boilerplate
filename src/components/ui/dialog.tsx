"use client";

import { Dialog as DialogPrimitive } from "@base-ui/react/dialog";
import { cva, type VariantProps } from "class-variance-authority";
import { cn } from "cn";
import { useTranslations } from "next-intl";
import type * as React from "react";
import { Button } from "@/components/ui/button";

// HeroUI Modal. The backdrop dims (or blurs) the page; the dialog is a 24px
// overlay surface with 24px padding. `placement="auto"` docks it to the bottom
// on phones and centers it from `sm`. Spacing follows HeroUI: header → body 8px,
// anything → footer 20px.

const dialogOverlayVariants = cva(
  "fixed inset-0 isolate z-50 motion-backdrop",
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

// Positioned with `top`/`bottom` read from variables and a fit-content height,
// so a `top-*` / `translate-y-*` passed in `className` still wins on its own.
const dialogContentVariants = cva(
  "fixed z-50 flex h-fit max-h-[calc(100dvh-2rem)] w-[calc(100%-2rem)] flex-col gap-5 overflow-clip rounded-3xl bg-overlay p-6 text-sm text-overlay-foreground shadow-overlay outline-none motion-dialog motion-dialog-placement sm:max-h-[calc(100dvh-5rem)] sm:w-[calc(100%-5rem)]",
  {
    variants: {
      placement: {
        auto: "[--dialog-bottom:1rem] [--dialog-top:auto] [--dialog-translate-y:0] sm:[--dialog-bottom:auto] sm:[--dialog-top:50%] sm:[--dialog-translate-y:-50%]",
        center:
          "[--dialog-bottom:auto] [--dialog-top:50%] [--dialog-translate-y:-50%]",
        top: "[--dialog-bottom:auto] [--dialog-top:1rem] [--dialog-translate-y:0] sm:[--dialog-top:2.5rem]",
        bottom:
          "[--dialog-bottom:1rem] [--dialog-top:auto] [--dialog-translate-y:0] sm:[--dialog-bottom:2.5rem]",
      },
      size: {
        xs: "max-w-xs",
        sm: "max-w-sm",
        md: "max-w-md",
        lg: "max-w-lg",
        cover: "",
        full: "",
      },
      scroll: {
        inside: "",
        outside:
          "relative h-auto max-h-none min-h-0 w-full shrink-0 sm:max-h-none sm:w-full",
      },
    },
    compoundVariants: [
      {
        scroll: "inside",
        size: ["xs", "sm", "md", "lg"],
        className:
          "top-(--dialog-top) bottom-(--dialog-bottom) left-1/2 -translate-x-1/2 translate-y-(--dialog-translate-y)",
      },
      {
        scroll: "inside",
        size: "cover",
        className:
          "inset-4 h-auto max-h-none w-auto sm:inset-10 sm:max-h-none sm:w-auto",
      },
      {
        scroll: "inside",
        size: "full",
        className:
          "inset-0 h-auto max-h-none w-auto rounded-none shadow-none sm:max-h-none sm:w-auto",
      },
      {
        scroll: "outside",
        placement: "auto",
        className: "mt-auto sm:my-auto",
      },
      { scroll: "outside", placement: "center", className: "my-auto" },
      { scroll: "outside", placement: "top", className: "mt-0" },
      { scroll: "outside", placement: "bottom", className: "mt-auto" },
      {
        scroll: "outside",
        size: "full",
        className: "min-h-full rounded-none shadow-none",
      },
      { scroll: "outside", size: "cover", className: "min-h-full" },
    ],
    defaultVariants: {
      placement: "auto",
      size: "md",
      scroll: "inside",
    },
  },
);

// HeroUI CloseButton: a 24px soft square-ish pill that shrinks when pressed.
const dialogCloseButtonClassName =
  "absolute end-4 top-4 isolate z-10 inline-flex size-6 shrink-0 origin-center transform-gpu items-center justify-center rounded-xl bg-default p-1 text-muted-foreground no-highlight outline-none select-none [transition:transform_250ms_var(--ease-out-quart),scale_250ms_var(--ease-out-quart),color_150ms_var(--ease-out),background-color_100ms_var(--ease-out),box-shadow_150ms_var(--ease-out)] hover:bg-default-hover focus-visible:focus-ring active:scale-[0.93] disabled:status-disabled motion-reduce:transition-none [&_svg]:pointer-events-none [&_svg]:-mx-0.5 [&_svg]:my-0.5 [&_svg]:size-4 [&_svg]:shrink-0";

// HeroUI's close glyph (gravity-ui Xmark), 16px.
function DialogCloseIcon() {
  return (
    <svg
      aria-hidden="true"
      fill="none"
      height="16"
      viewBox="0 0 16 16"
      width="16"
      xmlns="http://www.w3.org/2000/svg"
    >
      <path
        clipRule="evenodd"
        d="M3.47 3.47a.75.75 0 0 1 1.06 0L8 6.94l3.47-3.47a.75.75 0 1 1 1.06 1.06L9.06 8l3.47 3.47a.75.75 0 1 1-1.06 1.06L8 9.06l-3.47 3.47a.75.75 0 0 1-1.06-1.06L6.94 8 3.47 4.53a.75.75 0 0 1 0-1.06Z"
        fill="currentColor"
        fillRule="evenodd"
      />
    </svg>
  );
}

function Dialog({ ...props }: DialogPrimitive.Root.Props) {
  return <DialogPrimitive.Root data-slot="dialog" {...props} />;
}

function DialogTrigger({ ...props }: DialogPrimitive.Trigger.Props) {
  return <DialogPrimitive.Trigger data-slot="dialog-trigger" {...props} />;
}

function DialogPortal({ ...props }: DialogPrimitive.Portal.Props) {
  return <DialogPrimitive.Portal data-slot="dialog-portal" {...props} />;
}

function DialogClose({ ...props }: DialogPrimitive.Close.Props) {
  return <DialogPrimitive.Close data-slot="dialog-close" {...props} />;
}

function DialogOverlay({
  className,
  variant = "opaque",
  ...props
}: DialogPrimitive.Backdrop.Props &
  VariantProps<typeof dialogOverlayVariants>) {
  return (
    <DialogPrimitive.Backdrop
      data-slot="dialog-overlay"
      data-variant={variant}
      className={cn(dialogOverlayVariants({ variant }), className)}
      {...props}
    />
  );
}

function DialogContent({
  className,
  children,
  showCloseButton = true,
  placement = "auto",
  size = "md",
  scroll = "inside",
  backdrop = "opaque",
  ...props
}: DialogPrimitive.Popup.Props &
  VariantProps<typeof dialogContentVariants> & {
    showCloseButton?: boolean;
    backdrop?: VariantProps<typeof dialogOverlayVariants>["variant"];
  }) {
  const t = useTranslations("common.actions");
  const popup = (
    <DialogPrimitive.Popup
      data-slot="dialog-content"
      data-placement={placement}
      data-size={size}
      data-scroll={scroll}
      className={cn(
        dialogContentVariants({ placement, size, scroll }),
        className,
      )}
      {...props}
    >
      {showCloseButton && (
        <DialogPrimitive.Close
          data-slot="dialog-close"
          aria-label={t("close")}
          className={dialogCloseButtonClassName}
        >
          <DialogCloseIcon />
        </DialogPrimitive.Close>
      )}
      {children}
    </DialogPrimitive.Popup>
  );

  return (
    <DialogPortal>
      <DialogOverlay variant={backdrop} />
      {scroll === "outside" ? (
        // The viewport scrolls the whole dialog with the page.
        <DialogPrimitive.Viewport
          data-slot="dialog-viewport"
          className={cn(
            "fixed inset-0 z-50 flex flex-col items-center overflow-y-auto overscroll-contain p-4 scrollbar-thin sm:p-10",
            (size === "cover" || size === "full") && "items-stretch",
            size === "full" && "p-0 sm:p-0",
          )}
        >
          {popup}
        </DialogPrimitive.Viewport>
      ) : (
        popup
      )}
    </DialogPortal>
  );
}

function DialogHeader({ className, ...props }: React.ComponentProps<"div">) {
  return (
    <div
      data-slot="dialog-header"
      className={cn("flex flex-col gap-3", className)}
      {...props}
    />
  );
}

// HeroUI Modal.Icon: a 40px round badge above the title.
function DialogIcon({ className, ...props }: React.ComponentProps<"div">) {
  return (
    <div
      data-slot="dialog-icon"
      className={cn(
        "flex size-10 shrink-0 items-center justify-center rounded-3xl bg-default text-foreground select-none [&_svg:not([class*='size-'])]:size-5",
        className,
      )}
      {...props}
    />
  );
}

// HeroUI Modal.Body: muted copy. It scrolls when the dialog scrolls inside; the
// 3px inset keeps focus rings of fields at its edges from being clipped.
function DialogBody({ className, ...props }: React.ComponentProps<"div">) {
  return (
    <div
      data-slot="dialog-body"
      className={cn(
        "-mx-[3px] min-h-0 flex-1 p-[3px] text-sm leading-[1.43] text-muted-foreground in-data-[scroll=inside]:overflow-y-auto in-data-[scroll=inside]:overscroll-contain in-data-[scroll=inside]:scrollbar-thin [[data-slot=dialog-header]+&]:-mt-3",
        className,
      )}
      {...props}
    />
  );
}

function DialogFooter({
  className,
  showCloseButton = false,
  children,
  ...props
}: React.ComponentProps<"div"> & {
  showCloseButton?: boolean;
}) {
  return (
    <div
      data-slot="dialog-footer"
      className={cn(
        "flex flex-row flex-wrap items-center justify-end gap-2",
        className,
      )}
      {...props}
    >
      {children}
      {showCloseButton && (
        <DialogPrimitive.Close render={<Button variant="tertiary" />}>
          Close
        </DialogPrimitive.Close>
      )}
    </div>
  );
}

function DialogTitle({ className, ...props }: DialogPrimitive.Title.Props) {
  return (
    <DialogPrimitive.Title
      data-slot="dialog-title"
      className={cn(
        "align-middle font-heading text-base font-medium text-foreground",
        className,
      )}
      {...props}
    />
  );
}

function DialogDescription({
  className,
  ...props
}: DialogPrimitive.Description.Props) {
  return (
    <DialogPrimitive.Description
      data-slot="dialog-description"
      className={cn(
        "text-sm leading-5 text-muted-foreground *:[a]:underline *:[a]:underline-offset-3 *:[a]:hover:text-foreground",
        className,
      )}
      {...props}
    />
  );
}

export {
  Dialog,
  DialogBody,
  DialogClose,
  DialogCloseIcon,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogIcon,
  DialogOverlay,
  DialogPortal,
  DialogTitle,
  DialogTrigger,
  dialogCloseButtonClassName,
  dialogContentVariants,
  dialogOverlayVariants,
};
