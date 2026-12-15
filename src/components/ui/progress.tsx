"use client";

import { Progress as ProgressPrimitive } from "@base-ui/react/progress";
import { cva, type VariantProps } from "class-variance-authority";
import { cn } from "cn";
import { useLocale } from "next-intl";
import { intlLocale } from "@/i18n/config";

// HeroUI ProgressBar (and Meter, which looks the same): label and value on one
// row above a default-colored track. The fill eases its width over 300ms; with
// no value it becomes a 40% bar sweeping across the track every 1.5s.
const progressVariants = cva(
  "grid w-full grid-cols-[1fr_auto] gap-1 [--progress-radius:var(--radius-sm)] [--progress-height:--spacing(2)]",
  {
    variants: {
      size: {
        sm: "[--progress-radius:var(--radius-xs)] [--progress-height:--spacing(1)]",
        default: "",
        lg: "[--progress-radius:var(--radius-md)] [--progress-height:--spacing(3)]",
      },
      color: {
        default: "[--progress-fill:var(--default-foreground)]",
        primary: "[--progress-fill:var(--primary)]",
        success: "[--progress-fill:var(--success)]",
        warning: "[--progress-fill:var(--warning)]",
        danger: "[--progress-fill:var(--danger)]",
      },
    },
    defaultVariants: {
      size: "default",
      color: "primary",
    },
  },
);

function Progress({
  className,
  children,
  value,
  size = "default",
  color = "primary",
  locale,
  ...props
}: Omit<ProgressPrimitive.Root.Props, "color"> &
  VariantProps<typeof progressVariants>) {
  // The value text (and aria-valuetext) in the page's language.
  const appLocale = useLocale();
  return (
    <ProgressPrimitive.Root
      value={value}
      locale={locale ?? intlLocale(appLocale)}
      data-slot="progress"
      data-size={size}
      className={cn(progressVariants({ size, color }), className)}
      {...props}
    >
      {children}
      <ProgressTrack>
        <ProgressIndicator />
      </ProgressTrack>
    </ProgressPrimitive.Root>
  );
}

function ProgressTrack({ className, ...props }: ProgressPrimitive.Track.Props) {
  return (
    <ProgressPrimitive.Track
      className={cn(
        "relative col-span-full h-(--progress-height) w-full overflow-hidden rounded-(--progress-radius) bg-default",
        className,
      )}
      data-slot="progress-track"
      {...props}
    />
  );
}

function ProgressIndicator({
  className,
  ...props
}: ProgressPrimitive.Indicator.Props) {
  return (
    <ProgressPrimitive.Indicator
      data-slot="progress-indicator"
      className={cn(
        "absolute start-0 top-0 h-full rounded-(--progress-radius) bg-(--progress-fill) [transition:width_300ms_var(--ease-out)] motion-reduce:transition-none",
        "data-indeterminate:w-2/5 data-indeterminate:animate-progress-indeterminate rtl:[--progress-sweep-direction:-1] motion-reduce:data-indeterminate:animate-none",
        className,
      )}
      {...props}
    />
  );
}

function ProgressLabel({ className, ...props }: ProgressPrimitive.Label.Props) {
  return (
    <ProgressPrimitive.Label
      className={cn("col-start-1 w-fit text-sm font-medium", className)}
      data-slot="progress-label"
      {...props}
    />
  );
}

function ProgressValue({ className, ...props }: ProgressPrimitive.Value.Props) {
  return (
    <ProgressPrimitive.Value
      className={cn(
        "col-start-2 justify-self-end text-sm font-medium tabular-nums",
        className,
      )}
      data-slot="progress-value"
      {...props}
    />
  );
}

export {
  Progress,
  ProgressIndicator,
  ProgressLabel,
  ProgressTrack,
  ProgressValue,
};
