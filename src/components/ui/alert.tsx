import { cva, type VariantProps } from "class-variance-authority";
import { cn } from "cn";
import {
  CircleAlertIcon,
  CircleCheckIcon,
  InfoIcon,
  TriangleAlertIcon,
} from "lucide-react";
import type * as React from "react";

// HeroUI Alert: a surface card (24px radius, surface shadow) laid out as
// indicator | title + description | action. The status only tints the
// indicator and the title with the soft foreground colors; the description
// stays muted. A bare <svg> child works as the indicator too.
const alertVariants = cva(
  [
    "group/alert relative grid w-full grid-cols-[minmax(0,1fr)] items-start gap-x-4 rounded-[min(32px,var(--radius-3xl))] bg-surface px-4 py-3 text-left text-sm text-foreground shadow-surface",
    "has-[>svg]:grid-cols-[auto_minmax(0,1fr)] has-data-[slot=alert-indicator]:grid-cols-[auto_minmax(0,1fr)]",
    "has-data-[slot=alert-action]:grid-cols-[minmax(0,1fr)_auto] has-[>svg]:has-data-[slot=alert-action]:grid-cols-[auto_minmax(0,1fr)_auto] has-data-[slot=alert-indicator]:has-data-[slot=alert-action]:grid-cols-[auto_minmax(0,1fr)_auto]",
    "*:[svg]:col-start-1 *:[svg]:row-span-2 *:[svg]:row-start-1 *:[svg]:box-content *:[svg]:p-1 *:[svg]:select-none *:[svg:not([class*='size-'])]:size-4",
  ],
  {
    variants: {
      variant: {
        default: "*:[svg]:text-foreground",
        accent: "*:[svg]:text-primary-soft-foreground",
        success: "*:[svg]:text-success-soft-foreground",
        warning: "*:[svg]:text-warning-soft-foreground",
        destructive: "*:[svg]:text-danger-soft-foreground",
      },
    },
    defaultVariants: {
      variant: "default",
    },
  },
);

function Alert({
  className,
  variant = "default",
  ...props
}: React.ComponentProps<"div"> & VariantProps<typeof alertVariants>) {
  return (
    <div
      data-slot="alert"
      data-variant={variant}
      role="alert"
      className={cn(alertVariants({ variant }), className)}
      {...props}
    />
  );
}

const indicatorTone =
  "text-foreground group-data-[variant=accent]/alert:text-primary-soft-foreground group-data-[variant=destructive]/alert:text-danger-soft-foreground group-data-[variant=success]/alert:text-success-soft-foreground group-data-[variant=warning]/alert:text-warning-soft-foreground";

// HeroUI's status icon in a 24px box (16px icon, 4px padding), so it lines up
// with the 24px title line. Without children it shows the icon for the
// alert's status; CSS picks it, so this stays a server component.
function AlertIndicator({
  className,
  children,
  ...props
}: React.ComponentProps<"div">) {
  return (
    <div
      data-slot="alert-indicator"
      className={cn(
        "col-start-1 row-span-2 row-start-1 flex items-center justify-center p-1 select-none [&_svg]:pointer-events-none [&_svg]:shrink-0 [&_svg:not([class*='size-'])]:size-4",
        indicatorTone,
        className,
      )}
      {...props}
    >
      {children ?? (
        <>
          <InfoIcon
            aria-hidden="true"
            className="group-data-[variant=destructive]/alert:hidden group-data-[variant=success]/alert:hidden group-data-[variant=warning]/alert:hidden"
          />
          <CircleCheckIcon
            aria-hidden="true"
            className="hidden group-data-[variant=success]/alert:block"
          />
          <TriangleAlertIcon
            aria-hidden="true"
            className="hidden group-data-[variant=warning]/alert:block"
          />
          <CircleAlertIcon
            aria-hidden="true"
            className="hidden group-data-[variant=destructive]/alert:block"
          />
        </>
      )}
    </div>
  );
}

const contentColumn =
  "col-start-1 group-has-[>svg]/alert:col-start-2 group-has-data-[slot=alert-indicator]/alert:col-start-2";

function AlertTitle({ className, ...props }: React.ComponentProps<"div">) {
  return (
    <div
      data-slot="alert-title"
      className={cn(
        "text-sm leading-6 font-medium [&_a]:underline [&_a]:underline-offset-3",
        contentColumn,
        indicatorTone,
        className,
      )}
      {...props}
    />
  );
}

function AlertDescription({
  className,
  ...props
}: React.ComponentProps<"div">) {
  return (
    <div
      data-slot="alert-description"
      className={cn(
        "text-sm text-muted-foreground [&_a]:underline [&_a]:underline-offset-3 [&_a]:hover:text-foreground [&_p:not(:last-child)]:mb-4",
        contentColumn,
        className,
      )}
      {...props}
    />
  );
}

// Trailing slot (button, close button) in its own column, top-aligned with
// the title like HeroUI's flex row.
function AlertAction({ className, ...props }: React.ComponentProps<"div">) {
  return (
    <div
      data-slot="alert-action"
      className={cn(
        "col-start-[-2] row-span-2 row-start-1 flex items-center gap-2 self-start",
        className,
      )}
      {...props}
    />
  );
}

export { Alert, AlertAction, AlertDescription, AlertIndicator, AlertTitle };
