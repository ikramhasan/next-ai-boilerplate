"use client";

import { Tabs as TabsPrimitive } from "@base-ui/react/tabs";
import { cva, type VariantProps } from "class-variance-authority";
import { cn } from "cn";

// HeroUI tabs: `default` is HeroUI's primary variant (a pill track with a
// sliding segment), `line` is its secondary variant (an underline track with a
// sliding 2px bar). The selection indicator is Base UI's single Tabs.Indicator,
// positioned from its `--active-tab-*` variables, so it slides between tabs
// with HeroUI's 250ms fluid ease.
function Tabs({
  className,
  orientation = "horizontal",
  ...props
}: TabsPrimitive.Root.Props) {
  return (
    <TabsPrimitive.Root
      data-slot="tabs"
      data-orientation={orientation}
      className={cn(
        "group/tabs flex gap-2 data-horizontal:flex-col data-vertical:flex-row",
        className,
      )}
      {...props}
    />
  );
}

const tabsListVariants = cva(
  "group/tabs-list relative isolate flex text-muted-foreground group-data-horizontal/tabs:w-full group-data-horizontal/tabs:flex-row group-data-vertical/tabs:flex-col",
  {
    variants: {
      variant: {
        default:
          "rounded-[calc(var(--radius)*2.5)] bg-fill p-1 group-data-vertical/tabs:gap-1",
        line: "rounded-none bg-transparent p-0 group-data-horizontal/tabs:border-b group-data-horizontal/tabs:border-border group-data-vertical/tabs:border-s group-data-vertical/tabs:border-border",
      },
    },
    defaultVariants: {
      variant: "default",
    },
  },
);

const tabsIndicatorVariants = cva(
  "absolute top-0 left-0 -z-1 translate-x-(--active-tab-left) [transition:translate_250ms_var(--ease-out-fluid),width_250ms_var(--ease-out-fluid),height_250ms_var(--ease-out-fluid)] motion-reduce:transition-none",
  {
    variants: {
      variant: {
        default:
          "h-(--active-tab-height) w-(--active-tab-width) translate-y-(--active-tab-top) rounded-3xl bg-segment shadow-surface",
        line: "rounded-none bg-primary group-data-horizontal/tabs:top-auto group-data-horizontal/tabs:bottom-0 group-data-horizontal/tabs:h-0.5 group-data-horizontal/tabs:w-(--active-tab-width) group-data-vertical/tabs:h-(--active-tab-height) group-data-vertical/tabs:w-0.5 group-data-vertical/tabs:translate-x-0 group-data-vertical/tabs:translate-y-(--active-tab-top)",
      },
    },
    defaultVariants: {
      variant: "default",
    },
  },
);

function TabsList({
  className,
  variant = "default",
  children,
  ...props
}: TabsPrimitive.List.Props & VariantProps<typeof tabsListVariants>) {
  return (
    <TabsPrimitive.List
      data-slot="tabs-list"
      data-variant={variant}
      className={cn(tabsListVariants({ variant }), className)}
      {...props}
    >
      {children}
      <TabsPrimitive.Indicator
        data-slot="tabs-indicator"
        className={tabsIndicatorVariants({ variant })}
      />
    </TabsPrimitive.List>
  );
}

function TabsTrigger({ className, ...props }: TabsPrimitive.Tab.Props) {
  return (
    <TabsPrimitive.Tab
      data-slot="tabs-trigger"
      className={cn(
        "relative z-1 flex h-8 w-full items-center justify-center gap-1.5 rounded-3xl px-4 text-center text-sm font-medium whitespace-nowrap text-muted-foreground no-highlight outline-none [transition:color_150ms_var(--ease-smooth),background-color_150ms_var(--ease-smooth),box-shadow_150ms_var(--ease-out),opacity_150ms_var(--ease-smooth)] group-data-vertical/tabs:min-w-20 hover:not-data-active:not-data-disabled:opacity-70 focus-visible:focus-ring motion-reduce:transition-none data-active:text-segment-foreground data-disabled:status-disabled aria-disabled:status-disabled [&_svg]:pointer-events-none [&_svg]:shrink-0 [&_svg:not([class*='size-'])]:size-4",
        "group-data-[variant=line]/tabs-list:rounded-none group-data-[variant=line]/tabs-list:data-active:text-foreground",
        className,
      )}
      {...props}
    />
  );
}

function TabsContent({ className, ...props }: TabsPrimitive.Panel.Props) {
  return (
    <TabsPrimitive.Panel
      data-slot="tabs-content"
      className={cn("w-full flex-1 p-2 outline-none", className)}
      {...props}
    />
  );
}

export { Tabs, TabsContent, TabsList, TabsTrigger, tabsListVariants };
