import { NavigationMenu as NavigationMenuPrimitive } from "@base-ui/react/navigation-menu";
import { cva } from "class-variance-authority";
import { cn } from "cn";
import { ChevronDownIcon } from "lucide-react";

// No direct HeroUI equivalent. Derived from HeroUI Pro's Navbar (muted
// text-sm items that turn foreground on hover / when current) and HeroUI's
// Dropdown popover (bg-overlay, shadow-overlay, 22px radius, `motion-popup`
// enter/exit, rounded-2xl menu-item rows that press to 0.98). Moving between
// triggers slides the popup and resizes it with the 250ms fluid ease HeroUI
// uses for its tab indicator.
function NavigationMenu({
  align = "start",
  className,
  children,
  ...props
}: NavigationMenuPrimitive.Root.Props &
  Pick<NavigationMenuPrimitive.Positioner.Props, "align">) {
  return (
    <NavigationMenuPrimitive.Root
      data-slot="navigation-menu"
      className={cn(
        "group/navigation-menu relative flex max-w-max flex-1 items-center justify-center",
        className,
      )}
      {...props}
    >
      {children}
      <NavigationMenuPositioner align={align} />
    </NavigationMenuPrimitive.Root>
  );
}

function NavigationMenuList({
  className,
  ...props
}: React.ComponentPropsWithRef<typeof NavigationMenuPrimitive.List>) {
  return (
    <NavigationMenuPrimitive.List
      data-slot="navigation-menu-list"
      className={cn(
        "group flex flex-1 list-none items-center justify-center gap-1",
        className,
      )}
      {...props}
    />
  );
}

function NavigationMenuItem({
  className,
  ...props
}: React.ComponentPropsWithRef<typeof NavigationMenuPrimitive.Item>) {
  return (
    <NavigationMenuPrimitive.Item
      data-slot="navigation-menu-item"
      className={cn("relative", className)}
      {...props}
    />
  );
}

// HeroUI Pro `.navbar__item`: no background, color changes instantly.
const navigationMenuTriggerStyle = cva(
  "group/navigation-menu-trigger relative inline-flex w-max items-center justify-center gap-2 rounded-lg px-3 py-1.5 text-sm font-normal text-muted-foreground no-highlight outline-none hover:text-foreground focus-visible:focus-ring active:text-foreground disabled:status-disabled aria-disabled:status-disabled data-active:text-foreground data-disabled:status-disabled data-popup-open:text-foreground aria-[current=page]:text-foreground [&_svg:not([class*='size-'])]:size-4",
);

function NavigationMenuTrigger({
  className,
  children,
  ...props
}: NavigationMenuPrimitive.Trigger.Props) {
  return (
    <NavigationMenuPrimitive.Trigger
      data-slot="navigation-menu-trigger"
      className={cn(navigationMenuTriggerStyle(), "group gap-1", className)}
      {...props}
    >
      {children}
      <ChevronDownIcon
        className="size-3.5 shrink-0 transition duration-250 group-data-popup-open/navigation-menu-trigger:-rotate-180 motion-reduce:transition-none"
        aria-hidden="true"
      />
    </NavigationMenuPrimitive.Trigger>
  );
}

function NavigationMenuContent({
  className,
  ...props
}: NavigationMenuPrimitive.Content.Props) {
  return (
    <NavigationMenuPrimitive.Content
      data-slot="navigation-menu-content"
      className={cn(
        "h-full w-auto p-1.5 [transition:opacity_150ms_var(--ease-smooth),translate_250ms_var(--ease-out-fluid)] motion-reduce:transition-none data-ending-style:opacity-0 data-starting-style:opacity-0 data-ending-style:data-[activation-direction=left]:translate-x-8 data-ending-style:data-[activation-direction=right]:-translate-x-8 data-starting-style:data-[activation-direction=left]:-translate-x-8 data-starting-style:data-[activation-direction=right]:translate-x-8",
        className,
      )}
      {...props}
    />
  );
}

function NavigationMenuPositioner({
  className,
  side = "bottom",
  sideOffset = 8,
  align = "start",
  alignOffset = 0,
  ...props
}: NavigationMenuPrimitive.Positioner.Props) {
  return (
    <NavigationMenuPrimitive.Portal>
      <NavigationMenuPrimitive.Positioner
        side={side}
        sideOffset={sideOffset}
        align={align}
        alignOffset={alignOffset}
        className={cn(
          "isolate z-50 h-(--positioner-height) w-(--positioner-width) max-w-(--available-width) [transition:top_250ms_var(--ease-out-fluid),left_250ms_var(--ease-out-fluid),right_250ms_var(--ease-out-fluid),bottom_250ms_var(--ease-out-fluid)] motion-reduce:transition-none data-instant:transition-none data-[side=bottom]:before:absolute data-[side=bottom]:before:inset-x-0 data-[side=bottom]:before:-top-2 data-[side=bottom]:before:h-2 data-[side=top]:before:absolute data-[side=top]:before:inset-x-0 data-[side=top]:before:-bottom-2 data-[side=top]:before:h-2",
          className,
        )}
        {...props}
      >
        <NavigationMenuPrimitive.Popup className="relative h-(--popup-height) w-(--popup-width) min-w-55 rounded-[min(32px,calc(var(--radius-2xl)+var(--spacing)*1.5))] bg-overlay text-sm text-overlay-foreground shadow-overlay outline-none motion-popup [transition:width_250ms_var(--ease-out-fluid),height_250ms_var(--ease-out-fluid)] motion-reduce:transition-none">
          <NavigationMenuPrimitive.Viewport className="relative size-full overflow-hidden rounded-[inherit]" />
        </NavigationMenuPrimitive.Popup>
      </NavigationMenuPrimitive.Positioner>
    </NavigationMenuPrimitive.Portal>
  );
}

// Top-level links share the trigger look; inside a content panel they become
// HeroUI menu-item rows.
function NavigationMenuLink({
  className,
  ...props
}: NavigationMenuPrimitive.Link.Props) {
  return (
    <NavigationMenuPrimitive.Link
      data-slot="navigation-menu-link"
      className={cn(
        "relative flex items-center gap-2 rounded-lg px-3 py-1.5 text-sm text-muted-foreground no-highlight outline-none hover:text-foreground focus-visible:focus-ring active:text-foreground data-active:text-foreground [&_svg:not([class*='size-'])]:size-4",
        "in-data-[slot=navigation-menu-content]:min-h-9 in-data-[slot=navigation-menu-content]:w-full in-data-[slot=navigation-menu-content]:gap-3 in-data-[slot=navigation-menu-content]:rounded-2xl in-data-[slot=navigation-menu-content]:px-2.5 in-data-[slot=navigation-menu-content]:text-overlay-foreground in-data-[slot=navigation-menu-content]:[transition:transform_250ms_var(--ease-out-quart),scale_250ms_var(--ease-out-quart),box-shadow_150ms_var(--ease-out)] in-data-[slot=navigation-menu-content]:hover:bg-default in-data-[slot=navigation-menu-content]:active:scale-[0.98] in-data-[slot=navigation-menu-content]:active:will-change-transform in-data-[slot=navigation-menu-content]:data-active:bg-default in-data-[slot=navigation-menu-content]:motion-reduce:transition-none",
        className,
      )}
      {...props}
    />
  );
}

function NavigationMenuIndicator({
  className,
  ...props
}: React.ComponentPropsWithRef<typeof NavigationMenuPrimitive.Icon>) {
  return (
    <NavigationMenuPrimitive.Icon
      data-slot="navigation-menu-indicator"
      className={cn(
        "top-full z-1 flex h-1.5 items-end justify-center overflow-hidden",
        className,
      )}
      {...props}
    >
      <div className="relative top-[60%] h-2 w-2 rotate-45 rounded-tl-sm bg-overlay shadow-overlay" />
    </NavigationMenuPrimitive.Icon>
  );
}

export {
  NavigationMenu,
  NavigationMenuContent,
  NavigationMenuIndicator,
  NavigationMenuItem,
  NavigationMenuLink,
  NavigationMenuList,
  NavigationMenuPositioner,
  NavigationMenuTrigger,
  navigationMenuTriggerStyle,
};
