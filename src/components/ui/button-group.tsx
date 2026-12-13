import { mergeProps } from "@base-ui/react/merge-props";
import { useRender } from "@base-ui/react/use-render";
import { cva, type VariantProps } from "class-variance-authority";
import { cn } from "cn";

import { Separator } from "@/components/ui/separator";

// HeroUI button group: children touch (no gap), only the outer corners stay
// rounded (each child keeps its own radius there), outline borders between
// children are dropped, and buttons don't scale down while pressed.
const buttonGroupVariants = cva(
  "group/button-group inline-flex w-fit items-center justify-center *:focus-visible:z-10 has-[>[data-slot=button-group]]:gap-2 [&>[data-slot]:active]:scale-100 [&>[data-slot=select-trigger]:not([class*='w-'])]:w-fit [&>input]:flex-1",
  {
    variants: {
      orientation: {
        horizontal:
          "flex-row *:not-first-item:rounded-s-none *:not-first-item:border-s-0 *:not-last-item:rounded-e-none *:not-last-item:border-e-0",
        vertical:
          "flex-col *:not-first-item:rounded-t-none *:not-first-item:border-t-0 *:not-last-item:rounded-b-none *:not-last-item:border-b-0",
      },
    },
    defaultVariants: {
      orientation: "horizontal",
    },
  },
);

function ButtonGroup({
  className,
  orientation = "horizontal",
  ...props
}: React.ComponentProps<"div"> & VariantProps<typeof buttonGroupVariants>) {
  return (
    <div
      role="group"
      data-slot="button-group"
      data-orientation={orientation}
      className={cn(buttonGroupVariants({ orientation }), className)}
      {...props}
    />
  );
}

function ButtonGroupText({
  className,
  render,
  ...props
}: useRender.ComponentProps<"div">) {
  return useRender({
    defaultTagName: "div",
    props: mergeProps<"div">(
      {
        className: cn(
          "flex h-10 items-center gap-2 rounded-3xl bg-default px-4 text-sm font-medium text-default-foreground md:h-9 [&_svg]:pointer-events-none [&_svg:not([class*='size-'])]:size-4",
          className,
        ),
      },
      props,
    ),
    render,
    state: {
      slot: "button-group-text",
    },
  });
}

// HeroUI places the divider inside the button that follows it, so it picks up
// that button's text color: render it as the first child of every button
// except the first. Like shadcn, its orientation is the line's direction:
// `vertical` (default) in a horizontal group, `horizontal` in a vertical one.
// As a direct child of the group (the shadcn placement) it still draws a short
// divider over the seam between its neighbours.
function ButtonGroupSeparator({
  className,
  orientation = "vertical",
  ...props
}: React.ComponentProps<typeof Separator>) {
  return (
    <Separator
      data-slot="button-group-separator"
      orientation={orientation}
      aria-hidden
      render={<span />}
      className={cn(
        "pointer-events-none absolute rounded-sm bg-current opacity-15 [transition:opacity_150ms_var(--ease-smooth)] motion-reduce:transition-none",
        "data-vertical:-start-px data-vertical:top-1/4 data-vertical:h-1/2 data-vertical:w-px data-vertical:self-center",
        "data-horizontal:start-1/4 data-horizontal:-top-px data-horizontal:h-px data-horizontal:w-1/2 data-horizontal:self-center",
        "[[data-slot=button-group]>&[data-orientation]]:relative [[data-slot=button-group]>&[data-orientation]]:inset-auto [[data-slot=button-group]>&[data-orientation]]:z-10",
        "[[data-slot=button-group]>&[data-orientation=vertical]]:-me-px [[data-slot=button-group]>&[data-orientation=vertical]]:h-4.5",
        "[[data-slot=button-group]>&[data-orientation=horizontal]]:-mb-px [[data-slot=button-group]>&[data-orientation=horizontal]]:w-4.5",
        className,
      )}
      {...props}
    />
  );
}

export {
  ButtonGroup,
  ButtonGroupSeparator,
  ButtonGroupText,
  buttonGroupVariants,
};
