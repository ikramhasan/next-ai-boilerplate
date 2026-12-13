import { mergeProps } from "@base-ui/react/merge-props";
import { useRender } from "@base-ui/react/use-render";
import { cva, type VariantProps } from "class-variance-authority";
import { cn } from "cn";
import * as React from "react";

import { Button } from "@/components/ui/button";

// HeroUI Pro ChatAttachment, composer card: a bordered `surface` card with a
// 16px radius and 6px inset around a 40px file tile (10px radius, tinted by
// `tone`), a 13px/17px name over an 11px/15px detail line, and a 32px trailing
// action slot. An attachment fades and scales in from 0.96 over 200ms. While a
// file uploads or processes, its name shimmers; a failed one turns its detail
// line red.
const attachmentVariants = cva(
  "group/attachment relative flex w-fit max-w-full min-w-0 shrink-0 flex-wrap border border-border bg-surface text-surface-foreground [transition:opacity_200ms_var(--ease-out-quint),scale_200ms_var(--ease-out-quint),background-color_150ms_var(--ease-smooth)] starting:scale-[0.96] starting:opacity-0 has-[>[data-slot=attachment-trigger]:focus-visible]:focus-ring has-[>a,>button]:hover:bg-surface-secondary data-[state=idle]:border-dashed motion-reduce:transition-[opacity] motion-reduce:starting:scale-100",
  {
    variants: {
      size: {
        default:
          "gap-2.25 rounded-2xl has-data-[slot=attachment-content]:px-3 has-data-[slot=attachment-content]:py-2 has-data-[slot=attachment-media]:p-1.5 has-data-[slot=attachment-media]:pe-2.5",
        sm: "gap-2.25 rounded-2xl has-data-[slot=attachment-content]:px-3 has-data-[slot=attachment-content]:py-1.5 has-data-[slot=attachment-media]:p-1.5 has-data-[slot=attachment-media]:pe-2.5",
        xs: "gap-2 rounded-xl has-data-[slot=attachment-content]:px-2 has-data-[slot=attachment-content]:py-1 has-data-[slot=attachment-media]:p-1 has-data-[slot=attachment-media]:pe-2",
      },
      orientation: {
        horizontal: "min-w-40 items-center",
        vertical:
          "w-24 flex-col has-data-[slot=attachment-content]:w-30 has-data-[slot=attachment-media]:pe-1.5 has-data-[slot=attachment-content]:pb-2",
      },
    },
  },
);

function Attachment({
  className,
  state = "done",
  size = "default",
  orientation = "horizontal",
  ...props
}: React.ComponentProps<"div"> &
  VariantProps<typeof attachmentVariants> & {
    state?: "idle" | "uploading" | "processing" | "error" | "done";
  }) {
  return (
    <div
      data-slot="attachment"
      data-state={state}
      data-size={size}
      data-orientation={orientation}
      className={cn(attachmentVariants({ size, orientation }), className)}
      {...props}
    />
  );
}

const attachmentMediaVariants = cva(
  "relative flex aspect-square w-10 shrink-0 items-center justify-center overflow-hidden rounded-[10px] group-data-[orientation=vertical]/attachment:w-full group-data-[size=sm]/attachment:w-8.5 group-data-[size=sm]/attachment:rounded-[10px] group-data-[size=xs]/attachment:w-7 group-data-[size=xs]/attachment:rounded-lg group-data-[orientation=vertical]/attachment:*:data-[slot=spinner]:size-6! [&_svg]:pointer-events-none [&_svg:not([class*='size-'])]:size-5 group-data-[orientation=vertical]/attachment:[&_svg:not([class*='size-'])]:size-6 group-data-[size=sm]/attachment:[&_svg:not([class*='size-'])]:size-4.25 group-data-[size=xs]/attachment:[&_svg:not([class*='size-'])]:size-3.5",
  {
    variants: {
      variant: {
        icon: "",
        // A picture fills the tile. Until it is done, a 30% black scrim covers
        // it and a spinner inside turns white, like HeroUI's progress ring.
        image:
          "bg-surface-secondary *:[img]:aspect-square *:[img]:size-full *:[img]:object-cover after:pointer-events-none after:absolute after:inset-0 after:bg-black/30 after:opacity-0 after:transition-opacity after:duration-200 group-data-[state=error]/attachment:after:opacity-100 group-data-[state=processing]/attachment:after:opacity-100 group-data-[state=uploading]/attachment:after:opacity-100 *:data-[slot=spinner]:absolute *:data-[slot=spinner]:z-10 *:data-[slot=spinner]:text-white",
      },
      tone: {
        default: "",
        primary: "",
        success: "",
        warning: "",
        danger: "",
      },
    },
    compoundVariants: [
      {
        variant: "icon",
        tone: "default",
        className: "bg-default-soft text-default-soft-foreground",
      },
      {
        variant: "icon",
        tone: "primary",
        className: "bg-primary-soft text-primary-soft-foreground",
      },
      {
        variant: "icon",
        tone: "success",
        className: "bg-success-soft text-success-soft-foreground",
      },
      {
        variant: "icon",
        tone: "warning",
        className: "bg-warning-soft text-warning-soft-foreground",
      },
      {
        variant: "icon",
        tone: "danger",
        className: "bg-danger-soft text-danger-soft-foreground",
      },
    ],
    defaultVariants: {
      variant: "icon",
      tone: "default",
    },
  },
);

function AttachmentMedia({
  className,
  variant = "icon",
  tone = "default",
  ...props
}: React.ComponentProps<"div"> & VariantProps<typeof attachmentMediaVariants>) {
  return (
    <div
      data-slot="attachment-media"
      data-variant={variant}
      data-tone={tone}
      className={cn(attachmentMediaVariants({ variant, tone }), className)}
      {...props}
    />
  );
}

function AttachmentContent({
  className,
  ...props
}: React.ComponentProps<"div">) {
  return (
    <div
      data-slot="attachment-content"
      className={cn(
        "flex max-w-full min-w-0 flex-1 flex-col justify-center text-start group-data-[orientation=vertical]/attachment:px-1",
        className,
      )}
      {...props}
    />
  );
}

function AttachmentTitle({
  className,
  ...props
}: React.ComponentProps<"span">) {
  return (
    <span
      data-slot="attachment-title"
      className={cn(
        "block max-w-full min-w-0 truncate text-[0.8125rem] leading-[1.0625rem] font-medium text-foreground group-data-[size=xs]/attachment:text-xs group-data-[size=xs]/attachment:leading-4 group-data-[state=processing]/attachment:heroui-shimmer group-data-[state=uploading]/attachment:heroui-shimmer",
        className,
      )}
      {...props}
    />
  );
}

function AttachmentDescription({
  className,
  ...props
}: React.ComponentProps<"span">) {
  return (
    <span
      data-slot="attachment-description"
      className={cn(
        "block max-w-full min-w-0 truncate text-[0.6875rem] leading-[0.9375rem] text-muted-foreground tabular-nums group-data-[state=error]/attachment:text-danger-soft-foreground",
        className,
      )}
      {...props}
    />
  );
}

// Inline, the actions sit in the card's 32px trailing slot. On a vertical card
// they float over the tile's corner and, where the pointer can hover, show
// only while the card is hovered or focused.
function AttachmentActions({
  className,
  ...props
}: React.ComponentProps<"div">) {
  return (
    <div
      data-slot="attachment-actions"
      className={cn(
        "relative z-20 flex shrink-0 items-center gap-0.5 group-data-[orientation=vertical]/attachment:absolute group-data-[orientation=vertical]/attachment:top-3 group-data-[orientation=vertical]/attachment:right-3 group-data-[orientation=vertical]/attachment:gap-1 group-data-[orientation=vertical]/attachment:transition-opacity group-data-[orientation=vertical]/attachment:pointer-fine:opacity-0 group-data-[orientation=vertical]/attachment:pointer-fine:group-focus-within/attachment:opacity-100 group-data-[orientation=vertical]/attachment:pointer-fine:group-hover/attachment:opacity-100",
        className,
      )}
      {...props}
    />
  );
}

function AttachmentAction({
  className,
  variant,
  size = "icon-xs",
  ...props
}: React.ComponentProps<typeof Button>) {
  return (
    <Button
      data-slot="attachment-action"
      variant={variant ?? "ghost"}
      size={size}
      className={cn(
        "rounded-[10px] text-muted-foreground hover:bg-surface-secondary hover:text-foreground md:size-8 group-data-[orientation=vertical]/attachment:size-6 group-data-[orientation=vertical]/attachment:rounded-full group-data-[orientation=vertical]/attachment:bg-default/70 group-data-[orientation=vertical]/attachment:text-foreground group-data-[orientation=vertical]/attachment:shadow-overlay group-data-[orientation=vertical]/attachment:backdrop-blur-sm group-data-[orientation=vertical]/attachment:[&_svg:not([class*='size-'])]:size-3 [&_svg:not([class*='size-'])]:size-4",
        className,
      )}
      {...props}
    />
  );
}

function AttachmentTrigger({
  className,
  render,
  type,
  ...props
}: useRender.ComponentProps<"button">) {
  return useRender({
    defaultTagName: "button",
    props: mergeProps<"button">(
      {
        type: render ? type : (type ?? "button"),
        className: cn(
          "absolute inset-0 z-10 rounded-[inherit] no-highlight outline-none",
          className,
        ),
      },
      props,
    ),
    render,
    state: {
      slot: "attachment-trigger",
    },
  });
}

function AttachmentGroup({ className, ...props }: React.ComponentProps<"div">) {
  return (
    <div
      data-slot="attachment-group"
      className={cn(
        "flex min-w-0 scroll-fade-x snap-x snap-mandatory scroll-px-1 scrollbar-none gap-2 overflow-x-auto overscroll-x-contain py-1 *:data-[slot=attachment]:flex-none *:data-[slot=attachment]:snap-start",
        className,
      )}
      {...props}
    />
  );
}

export {
  Attachment,
  AttachmentAction,
  AttachmentActions,
  AttachmentContent,
  AttachmentDescription,
  AttachmentGroup,
  AttachmentMedia,
  AttachmentTitle,
  AttachmentTrigger,
};
