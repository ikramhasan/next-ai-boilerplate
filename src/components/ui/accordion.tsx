import { Accordion as AccordionPrimitive } from "@base-ui/react/accordion";
import { cn } from "cn";
import { ChevronDownIcon } from "lucide-react";

// HeroUI accordion: full-width rows separated by a 1px line, a chevron that
// turns -180deg in 250ms, and a panel whose height and opacity ease over 200ms.
// `surface` puts the rows on a rounded surface card with inset separators.
function Accordion({
  className,
  variant = "default",
  hideSeparator = false,
  ...props
}: AccordionPrimitive.Root.Props & {
  variant?: "default" | "surface";
  hideSeparator?: boolean;
}) {
  return (
    <AccordionPrimitive.Root
      data-slot="accordion"
      data-variant={variant}
      data-hide-separator={hideSeparator || undefined}
      className={cn(
        "group/accordion flex w-full flex-col [contain:layout_style] data-[variant=surface]:rounded-3xl data-[variant=surface]:bg-surface data-[variant=surface]:text-surface-foreground",
        className,
      )}
      {...props}
    />
  );
}

function AccordionItem({ className, ...props }: AccordionPrimitive.Item.Props) {
  return (
    <AccordionPrimitive.Item
      data-slot="accordion-item"
      className={cn(
        "group/accordion-item relative after:absolute after:start-0 after:bottom-0 after:h-px after:w-full after:rounded-xs after:bg-separator last:after:hidden group-data-hide-separator/accordion:after:hidden group-data-[variant=surface]/accordion:after:start-[3%] group-data-[variant=surface]/accordion:after:w-[94%] group-data-[variant=surface]/accordion:after:bg-surface-foreground/6",
        className,
      )}
      {...props}
    />
  );
}

function AccordionTrigger({
  className,
  children,
  ...props
}: AccordionPrimitive.Trigger.Props) {
  return (
    <AccordionPrimitive.Header className="flex">
      <AccordionPrimitive.Trigger
        data-slot="accordion-trigger"
        className={cn(
          "group/accordion-trigger relative flex flex-1 items-center justify-between px-4 py-4 text-start text-sm font-medium no-highlight outline-none [transition:opacity_150ms_var(--ease-out),box-shadow_150ms_var(--ease-out)] hover:not-aria-expanded:bg-[color-mix(in_oklab,var(--foreground)_3%,transparent_90%)] focus-visible:focus-ring motion-reduce:transition-none disabled:status-disabled aria-disabled:status-disabled data-disabled:status-disabled",
          "group-data-[variant=surface]/accordion:hover:not-aria-expanded:bg-default group-data-[variant=surface]/accordion:group-first/accordion-item:rounded-t-3xl group-data-[variant=surface]/accordion:group-last/accordion-item:not-aria-expanded:rounded-b-3xl",
          className,
        )}
        {...props}
      >
        {children}
        <ChevronDownIcon
          data-slot="accordion-trigger-icon"
          aria-hidden="true"
          className="pointer-events-none ms-auto size-4 shrink-0 text-muted-foreground transition duration-250 group-aria-expanded/accordion-trigger:-rotate-180 motion-reduce:transition-none"
        />
      </AccordionPrimitive.Trigger>
    </AccordionPrimitive.Header>
  );
}

function AccordionContent({
  className,
  children,
  ...props
}: AccordionPrimitive.Panel.Props) {
  return (
    <AccordionPrimitive.Panel
      data-slot="accordion-content"
      className="h-(--accordion-panel-height) overflow-clip text-sm opacity-0 [transition:height_200ms_var(--ease-out-quad),opacity_200ms_var(--ease-out)] motion-reduce:transition-none data-ending-style:h-0 data-open:will-change-[height,opacity] data-open:not-data-starting-style:opacity-100 data-starting-style:h-0"
      {...props}
    >
      <div
        className={cn(
          "px-4 pt-0 pb-4 text-muted-foreground [&_a]:underline [&_a]:underline-offset-3 [&_a]:hover:text-foreground [&_p:not(:last-child)]:mb-4",
          className,
        )}
      >
        {children}
      </div>
    </AccordionPrimitive.Panel>
  );
}

export { Accordion, AccordionContent, AccordionItem, AccordionTrigger };
