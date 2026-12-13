import { mergeProps } from "@base-ui/react/merge-props";
import { useRender } from "@base-ui/react/use-render";
import { cva, type VariantProps } from "class-variance-authority";
import { cn } from "cn";
import * as React from "react";

// No HeroUI Pro equivalent: an inline conversation notice built from HeroUI's
// muted supporting text (14px, `muted`), `separator` rules for the divider
// variant, and the Link underline treatment (1.5px `separator-tertiary`
// decoration, offset 4px, darkening on hover).
const markerVariants = cva(
  "group/marker relative flex min-h-5 w-full items-center gap-2 text-left text-sm text-muted-foreground [&_svg]:pointer-events-none [&_svg]:shrink-0 [&_svg:not([class*='size-'])]:size-4 [a]:rounded-sm [a]:underline [a]:decoration-separator-tertiary [a]:decoration-[1.5px] [a]:underline-offset-4 [a]:outline-none [a]:[transition:color_100ms_var(--ease-smooth),text-decoration-color_100ms_var(--ease-smooth)] [a]:hover:text-foreground [a]:hover:decoration-muted-foreground/50 [a]:focus-visible:focus-ring",
  {
    variants: {
      variant: {
        default: "",
        separator:
          "before:me-1 before:h-px before:min-w-0 before:flex-1 before:bg-separator after:ms-1 after:h-px after:min-w-0 after:flex-1 after:bg-separator",
        border: "border-b border-separator pb-2",
      },
    },
  },
);

function Marker({
  className,
  variant = "default",
  render,
  ...props
}: useRender.ComponentProps<"div"> & VariantProps<typeof markerVariants>) {
  return useRender({
    defaultTagName: "div",
    props: mergeProps<"div">(
      {
        className: cn(markerVariants({ variant, className })),
      },
      props,
    ),
    render,
    state: {
      slot: "marker",
      variant,
    },
  });
}

function MarkerIcon({ className, ...props }: React.ComponentProps<"span">) {
  return (
    <span
      data-slot="marker-icon"
      aria-hidden="true"
      className={cn(
        "flex size-4 shrink-0 items-center justify-center [&_svg:not([class*='size-'])]:size-4",
        className,
      )}
      {...props}
    />
  );
}

function MarkerContent({ className, ...props }: React.ComponentProps<"span">) {
  return (
    <span
      data-slot="marker-content"
      className={cn(
        "min-w-0 wrap-break-word group-data-[variant=separator]/marker:flex-none group-data-[variant=separator]/marker:text-center *:[a]:rounded-sm *:[a]:underline *:[a]:decoration-separator-tertiary *:[a]:decoration-[1.5px] *:[a]:underline-offset-4 *:[a]:outline-none *:[a]:[transition:color_100ms_var(--ease-smooth),text-decoration-color_100ms_var(--ease-smooth)] *:[a]:hover:text-foreground *:[a]:hover:decoration-muted-foreground/50 *:[a]:focus-visible:focus-ring",
        className,
      )}
      {...props}
    />
  );
}

export { Marker, MarkerContent, MarkerIcon, markerVariants };
