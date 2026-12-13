"use client";

import { Collapsible as CollapsiblePrimitive } from "@base-ui/react/collapsible";
import { cn } from "cn";
import { ChevronDownIcon } from "lucide-react";

// HeroUI Disclosure: an unstyled trigger (usually a Button through `render`),
// a chevron indicator that turns -180deg in 250ms, and content whose height
// and opacity ease over 200ms.
function Collapsible({ className, ...props }: CollapsiblePrimitive.Root.Props) {
  return (
    <CollapsiblePrimitive.Root
      data-slot="collapsible"
      className={cn("relative", className)}
      {...props}
    />
  );
}

function CollapsibleTrigger({
  className,
  ...props
}: CollapsiblePrimitive.Trigger.Props) {
  return (
    <CollapsiblePrimitive.Trigger
      data-slot="collapsible-trigger"
      className={cn(
        "group/collapsible-trigger no-highlight outline-none focus-visible:focus-ring disabled:status-disabled aria-disabled:status-disabled",
        className,
      )}
      {...props}
    />
  );
}

function CollapsibleIndicator({
  className,
  ...props
}: React.ComponentProps<typeof ChevronDownIcon>) {
  return (
    <ChevronDownIcon
      data-slot="collapsible-indicator"
      aria-hidden="true"
      className={cn(
        "pointer-events-none ms-auto size-4 shrink-0 text-inherit transition duration-250 group-aria-expanded/collapsible-trigger:-rotate-180 motion-reduce:transition-none",
        className,
      )}
      {...props}
    />
  );
}

function CollapsibleContent({
  className,
  ...props
}: CollapsiblePrimitive.Panel.Props) {
  return (
    <CollapsiblePrimitive.Panel
      data-slot="collapsible-content"
      className={cn(
        "h-(--collapsible-panel-height) overflow-clip opacity-0 [transition:height_200ms_var(--ease-out-quad),opacity_200ms_var(--ease-out)] motion-reduce:transition-none data-ending-style:h-0 data-open:will-change-[height,opacity] data-open:not-data-starting-style:opacity-100 data-starting-style:h-0",
        className,
      )}
      {...props}
    />
  );
}

export {
  Collapsible,
  CollapsibleContent,
  CollapsibleIndicator,
  CollapsibleTrigger,
};
