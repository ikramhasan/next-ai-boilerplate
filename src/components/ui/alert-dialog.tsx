"use client";

import { AlertDialog as AlertDialogPrimitive } from "@base-ui/react/alert-dialog";
import { cva, type VariantProps } from "class-variance-authority";
import { cn } from "cn";
import type * as React from "react";

import { Button } from "@/components/ui/button";
import {
  dialogContentVariants,
  dialogOverlayVariants,
} from "@/components/ui/dialog";

// HeroUI AlertDialog: the Modal surface and motion, a status icon above the
// title, muted body copy, and actions aligned to the end.

function AlertDialog({ ...props }: AlertDialogPrimitive.Root.Props) {
  return <AlertDialogPrimitive.Root data-slot="alert-dialog" {...props} />;
}

function AlertDialogTrigger({ ...props }: AlertDialogPrimitive.Trigger.Props) {
  return (
    <AlertDialogPrimitive.Trigger data-slot="alert-dialog-trigger" {...props} />
  );
}

function AlertDialogPortal({ ...props }: AlertDialogPrimitive.Portal.Props) {
  return (
    <AlertDialogPrimitive.Portal data-slot="alert-dialog-portal" {...props} />
  );
}

function AlertDialogOverlay({
  className,
  variant = "opaque",
  ...props
}: AlertDialogPrimitive.Backdrop.Props &
  VariantProps<typeof dialogOverlayVariants>) {
  return (
    <AlertDialogPrimitive.Backdrop
      data-slot="alert-dialog-overlay"
      data-variant={variant}
      className={cn(dialogOverlayVariants({ variant }), className)}
      {...props}
    />
  );
}

// `default` is HeroUI's default size (md).
const ALERT_DIALOG_SIZES = {
  default: "md",
  xs: "xs",
  sm: "sm",
  md: "md",
  lg: "lg",
  cover: "cover",
} as const;

function AlertDialogContent({
  className,
  size = "default",
  placement = "auto",
  backdrop = "opaque",
  ...props
}: AlertDialogPrimitive.Popup.Props & {
  size?: keyof typeof ALERT_DIALOG_SIZES;
  placement?: VariantProps<typeof dialogContentVariants>["placement"];
  backdrop?: VariantProps<typeof dialogOverlayVariants>["variant"];
}) {
  const dialogSize = ALERT_DIALOG_SIZES[size];

  return (
    <AlertDialogPortal>
      <AlertDialogOverlay variant={backdrop} />
      <AlertDialogPrimitive.Popup
        data-slot="alert-dialog-content"
        data-placement={placement}
        data-size={dialogSize}
        className={cn(
          "group/alert-dialog-content",
          dialogContentVariants({ placement, size: dialogSize }),
          className,
        )}
        {...props}
      />
    </AlertDialogPortal>
  );
}

function AlertDialogHeader({
  className,
  ...props
}: React.ComponentProps<"div">) {
  return (
    <div
      data-slot="alert-dialog-header"
      className={cn("flex flex-col gap-3", className)}
      {...props}
    />
  );
}

function AlertDialogFooter({
  className,
  ...props
}: React.ComponentProps<"div">) {
  return (
    <div
      data-slot="alert-dialog-footer"
      className={cn(
        "flex flex-row flex-wrap items-center justify-end gap-2",
        className,
      )}
      {...props}
    />
  );
}

const alertDialogMediaVariants = cva(
  "flex size-10 shrink-0 items-center justify-center rounded-3xl select-none *:[svg:not([class*='size-'])]:size-5",
  {
    variants: {
      status: {
        default: "bg-default text-foreground",
        primary: "bg-primary-soft text-primary-soft-foreground",
        success: "bg-success-soft text-success-soft-foreground",
        warning: "bg-warning-soft text-warning-soft-foreground",
        danger: "bg-danger-soft text-danger-soft-foreground",
      },
    },
    defaultVariants: {
      status: "default",
    },
  },
);

type AlertDialogStatus = NonNullable<
  VariantProps<typeof alertDialogMediaVariants>["status"]
>;

// HeroUI's default status glyphs (gravity-ui, 16px drawn at 20px).
const STATUS_ICON_PATHS: Record<AlertDialogStatus, string> = {
  default:
    "M8 13.5a5.5 5.5 0 1 0 0-11a5.5 5.5 0 0 0 0 11M8 15A7 7 0 1 0 8 1a7 7 0 0 0 0 14m1-9.5a1 1 0 1 1-2 0a1 1 0 0 1 2 0m-.25 3a.75.75 0 0 0-1.5 0V11a.75.75 0 0 0 1.5 0z",
  primary:
    "M8 13.5a5.5 5.5 0 1 0 0-11a5.5 5.5 0 0 0 0 11M8 15A7 7 0 1 0 8 1a7 7 0 0 0 0 14m1-9.5a1 1 0 1 1-2 0a1 1 0 0 1 2 0m-.25 3a.75.75 0 0 0-1.5 0V11a.75.75 0 0 0 1.5 0z",
  success:
    "M13.5 8a5.5 5.5 0 1 1-11 0a5.5 5.5 0 0 1 11 0M15 8A7 7 0 1 1 1 8a7 7 0 0 1 14 0m-3.9-1.55a.75.75 0 1 0-1.2-.9L7.419 8.858L6.03 7.47a.75.75 0 0 0-1.06 1.06l2 2a.75.75 0 0 0 1.13-.08z",
  warning:
    "M7.134 2.994L2.217 11.5a1 1 0 0 0 .866 1.5h9.834a1 1 0 0 0 .866-1.5L8.866 2.993a1 1 0 0 0-1.732 0m3.03-.75c-.962-1.665-3.366-1.665-4.329 0L.918 10.749c-.963 1.666.24 3.751 2.165 3.751h9.834c1.925 0 3.128-2.085 2.164-3.751zM8 5a.75.75 0 0 1 .75.75v2a.75.75 0 0 1-1.5 0v-2A.75.75 0 0 1 8 5m1 5.75a1 1 0 1 1-2 0a1 1 0 0 1 2 0",
  danger:
    "M8 13.5a5.5 5.5 0 1 0 0-11a5.5 5.5 0 0 0 0 11M8 15A7 7 0 1 0 8 1a7 7 0 0 0 0 14m1-4.5a1 1 0 1 1-2 0a1 1 0 0 1 2 0M8.75 5a.75.75 0 0 0-1.5 0v2.5a.75.75 0 0 0 1.5 0z",
};

// HeroUI AlertDialog.Icon. Pass `status` for the tone; without children it
// draws that status's default icon.
function AlertDialogMedia({
  className,
  status = "default",
  children,
  ...props
}: React.ComponentProps<"div"> &
  VariantProps<typeof alertDialogMediaVariants>) {
  const tone = status ?? "default";

  return (
    <div
      data-slot="alert-dialog-media"
      data-status={tone}
      className={cn(alertDialogMediaVariants({ status: tone }), className)}
      {...props}
    >
      {children ?? (
        <svg
          aria-hidden="true"
          data-slot="alert-dialog-default-icon"
          fill="none"
          height="16"
          viewBox="0 0 16 16"
          width="16"
          xmlns="http://www.w3.org/2000/svg"
        >
          <path
            clipRule="evenodd"
            d={STATUS_ICON_PATHS[tone]}
            fill="currentColor"
            fillRule="evenodd"
          />
        </svg>
      )}
    </div>
  );
}

function AlertDialogTitle({
  className,
  ...props
}: React.ComponentProps<typeof AlertDialogPrimitive.Title>) {
  return (
    <AlertDialogPrimitive.Title
      data-slot="alert-dialog-title"
      className={cn(
        "align-middle font-heading text-base font-medium text-foreground",
        className,
      )}
      {...props}
    />
  );
}

function AlertDialogDescription({
  className,
  ...props
}: React.ComponentProps<typeof AlertDialogPrimitive.Description>) {
  return (
    <AlertDialogPrimitive.Description
      data-slot="alert-dialog-description"
      className={cn(
        "text-sm leading-[1.43] text-muted-foreground *:[a]:underline *:[a]:underline-offset-3 *:[a]:hover:text-foreground",
        className,
      )}
      {...props}
    />
  );
}

// HeroUI AlertDialog.Body: muted copy that scrolls when the dialog runs out of
// room. Directly after the header it sits 8px below it.
function AlertDialogBody({ className, ...props }: React.ComponentProps<"div">) {
  return (
    <div
      data-slot="alert-dialog-body"
      className={cn(
        "-mx-[3px] min-h-0 flex-1 overflow-y-auto overscroll-contain p-[3px] text-sm leading-[1.43] text-muted-foreground scrollbar-thin [[data-slot=alert-dialog-header]+&]:-mt-3",
        className,
      )}
      {...props}
    />
  );
}

function AlertDialogAction({
  className,
  ...props
}: React.ComponentProps<typeof Button>) {
  return (
    <Button
      data-slot="alert-dialog-action"
      className={cn(className)}
      {...props}
    />
  );
}

function AlertDialogCancel({
  className,
  variant = "tertiary",
  size = "default",
  ...props
}: AlertDialogPrimitive.Close.Props &
  Pick<React.ComponentProps<typeof Button>, "variant" | "size">) {
  return (
    <AlertDialogPrimitive.Close
      data-slot="alert-dialog-cancel"
      className={cn(className)}
      render={<Button variant={variant} size={size} />}
      {...props}
    />
  );
}

export {
  AlertDialog,
  AlertDialogAction,
  AlertDialogBody,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogMedia,
  AlertDialogOverlay,
  AlertDialogPortal,
  AlertDialogTitle,
  AlertDialogTrigger,
};
