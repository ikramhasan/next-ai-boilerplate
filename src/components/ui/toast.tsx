"use client";

import { Toast as ToastPrimitive } from "@base-ui/react/toast";
import { cn } from "cn";
import {
  CircleAlertIcon,
  CircleCheckIcon,
  InfoIcon,
  TriangleAlertIcon,
  XIcon,
} from "lucide-react";
import { useTranslations } from "next-intl";
import * as React from "react";
import { Button } from "@/components/ui/button";
import { Spinner } from "@/components/ui/spinner";

/** Extra per-toast data: `indicator` replaces the status icon (`null` hides it). */
interface ToastData {
  indicator?: React.ReactNode;
}

const toast = ToastPrimitive.createToastManager<ToastData>();

type ToastPlacement =
  | "top-start"
  | "top"
  | "top-end"
  | "bottom-start"
  | "bottom"
  | "bottom-end";

function ToastProvider({ ...props }: ToastPrimitive.Provider.Props) {
  return <ToastPrimitive.Provider {...props} />;
}

function ToastPortal({ ...props }: ToastPrimitive.Portal.Props) {
  return <ToastPrimitive.Portal data-slot="toast-portal" {...props} />;
}

// HeroUI toast region: 460px wide (full width minus 1rem gutters on phones),
// 1rem from the edges. Toasts are absolutely positioned inside it and stack
// away from the edge. `expanded` keeps the stack fanned out.
function ToastViewport({
  className,
  placement = "bottom",
  expanded = false,
  ...props
}: ToastPrimitive.Viewport.Props & {
  placement?: ToastPlacement;
  expanded?: boolean;
}) {
  return (
    <ToastPrimitive.Viewport
      data-slot="toast-viewport"
      data-placement={placement}
      data-force-expanded={expanded ? "" : undefined}
      className={cn(
        "group/toast-viewport pointer-events-none fixed z-100 w-[calc(100vw-2rem)] outline-none [--toast-gap:12px] [--toast-peek:12px] [--toast-width:460px] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-focus sm:w-(--toast-width)",
        "data-[placement=bottom]:bottom-4 data-[placement=bottom]:left-1/2 data-[placement=bottom]:-translate-x-1/2 data-[placement=bottom-end]:end-4 data-[placement=bottom-end]:bottom-4 data-[placement=bottom-start]:start-4 data-[placement=bottom-start]:bottom-4",
        "data-[placement=top]:top-4 data-[placement=top]:left-1/2 data-[placement=top]:-translate-x-1/2 data-[placement=top-end]:end-4 data-[placement=top-end]:top-4 data-[placement=top-start]:start-4 data-[placement=top-start]:top-4",
        className,
      )}
      {...props}
    />
  );
}

/*
 * HeroUI toast motion, driven by Base UI's stacking variables:
 *   collapsed  each toast behind the front one peeks 12px out and shrinks 5%
 *              per step, clipped to the front toast's height
 *   expanded   (hover / focus) toasts fan out with a 12px gap at full size
 *   enter      slides in from 100% of its height past the edge (350ms)
 *   exit       the front toast slides back out (250ms) and fades (150ms);
 *              toasts behind it fade and shrink to 96% (200ms)
 *   swipe      follows the pointer, then leaves in the swipe direction
 * All on the fluid ease-out curve. `--dir` flips the axis for top placements.
 */
const toastMotion = [
  "[--dir:-1] group-data-[placement^=top]/toast-viewport:[--dir:1]",
  "[--toast-enter:0%] [--toast-out-x:0px] [--toast-out-y:0px] [--toast-scale-base:max(0,calc(1-var(--toast-index)*0.05))] [--toast-scale:var(--toast-scale-base)] [--toast-y:calc(var(--toast-index)*var(--toast-peek))]",
  "[--toast-ease:var(--ease-out-fluid)] [--toast-opacity-duration:150ms] [--toast-translate-duration:350ms]",
  "h-(--toast-frontmost-height) [transform:translateX(calc(var(--toast-swipe-movement-x,0px)+var(--toast-out-x)))_translateY(calc(var(--toast-swipe-movement-y,0px)+var(--toast-out-y)+var(--dir)*(var(--toast-y)+var(--toast-enter))))_scale(var(--toast-scale))]",
  "[transition:transform_var(--toast-translate-duration)_var(--toast-ease),height_350ms_var(--toast-ease),opacity_var(--toast-opacity-duration)_var(--toast-ease)] motion-reduce:transition-none",
  // Expanded, from hover / focus or the `expanded` viewport prop
  "[&:is([data-expanded],[data-force-expanded]_*)]:h-(--toast-height) [&:is([data-expanded],[data-force-expanded]_*)]:[--toast-scale-base:1] [&:is([data-expanded],[data-force-expanded]_*)]:[--toast-y:calc(var(--toast-offset-y)+var(--toast-index)*var(--toast-gap))]",
  // Collapsed toasts behind the front one show only their top edge
  "[&:has([data-behind]):not([data-expanded]):not([data-force-expanded]_*)]:overflow-hidden",
  "data-starting-style:[--toast-enter:-100%]",
  "data-limited:pointer-events-none data-limited:opacity-0",
  "data-ending-style:pointer-events-none data-ending-style:opacity-0",
  "[&[data-ending-style][data-frontmost]:not([data-swipe-direction])]:[--toast-enter:-100%] [&[data-ending-style][data-frontmost]:not([data-swipe-direction])]:[--toast-scale:1] [&[data-ending-style][data-frontmost]:not([data-swipe-direction])]:[--toast-translate-duration:250ms]",
  "[&[data-ending-style]:not([data-frontmost])]:[--toast-scale:calc(var(--toast-scale-base)*0.96)] [&[data-ending-style]:not([data-frontmost])]:[--toast-translate-duration:200ms]",
  "data-swiping:[--toast-translate-duration:0ms] data-ending-style:data-[swipe-direction=down]:[--toast-out-y:150%] data-ending-style:data-[swipe-direction=left]:[--toast-out-x:-150%] data-ending-style:data-[swipe-direction=right]:[--toast-out-x:150%] data-ending-style:data-[swipe-direction=up]:[--toast-out-y:-150%]",
  // Hit area over the gap, so moving between expanded toasts keeps them open
  "after:absolute after:inset-x-0 after:-z-10 after:bottom-full after:h-[calc(var(--toast-gap)+1px)] after:content-none group-data-[placement^=top]/toast-viewport:after:top-full group-data-[placement^=top]/toast-viewport:after:bottom-auto [&:is([data-expanded],[data-force-expanded]_*)]:after:content-['']",
];

// Status tones: the title takes the soft foreground of accent, success,
// warning and danger; the indicator does too, except for accent.
const toastTone = [
  "[--toast-indicator-tone:var(--overlay-foreground)] [--toast-title-tone:var(--overlay-foreground)]",
  "data-[type=accent]:[--toast-title-tone:var(--primary-soft-foreground)] data-[type=info]:[--toast-title-tone:var(--primary-soft-foreground)]",
  "data-[type=success]:[--toast-indicator-tone:var(--success-soft-foreground)] data-[type=success]:[--toast-title-tone:var(--success-soft-foreground)]",
  "data-[type=warning]:[--toast-indicator-tone:var(--warning-soft-foreground)] data-[type=warning]:[--toast-title-tone:var(--warning-soft-foreground)]",
  "data-[type=danger]:[--toast-indicator-tone:var(--danger-soft-foreground)] data-[type=danger]:[--toast-title-tone:var(--danger-soft-foreground)] data-[type=error]:[--toast-indicator-tone:var(--danger-soft-foreground)] data-[type=error]:[--toast-title-tone:var(--danger-soft-foreground)]",
];

// HeroUI toast: a surface card with the overlay shadow and 24px radius.
function Toast({ className, ...props }: ToastPrimitive.Root.Props) {
  return (
    <ToastPrimitive.Root
      data-slot="toast"
      className={cn(
        "group/toast pointer-events-auto absolute inset-x-0 bottom-0 z-[calc(1000-var(--toast-index))] origin-bottom rounded-[min(32px,var(--radius-3xl))] bg-surface text-overlay-foreground shadow-overlay outline-none select-none focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-focus group-data-[placement^=top]/toast-viewport:top-0 group-data-[placement^=top]/toast-viewport:bottom-auto group-data-[placement^=top]/toast-viewport:origin-top",
        toastTone,
        toastMotion,
        className,
      )}
      {...props}
    />
  );
}

// Indicator | title + description | action. Below `sm` the action drops
// under the text. Fades out while the toast sits collapsed behind another.
function ToastContent({ className, ...props }: ToastPrimitive.Content.Props) {
  return (
    <ToastPrimitive.Content
      data-slot="toast-content"
      className={cn(
        "grid grid-cols-[auto_minmax(0,1fr)] items-start justify-start gap-x-1.5 gap-y-2 px-4 py-3 transition-opacity duration-200 ease-out-fluid motion-reduce:transition-none sm:grid-cols-[auto_minmax(0,1fr)_auto] sm:gap-y-0",
        "not-has-data-[slot=toast-indicator]:grid-cols-1 sm:not-has-data-[slot=toast-indicator]:grid-cols-[minmax(0,1fr)_auto]",
        "[&[data-behind]:not([data-expanded]):not([data-force-expanded]_*)]:opacity-0",
        className,
      )}
      {...props}
    />
  );
}

function ToastTitle({ className, ...props }: ToastPrimitive.Title.Props) {
  return (
    <ToastPrimitive.Title
      data-slot="toast-title"
      className={cn(
        "text-sm leading-5 font-medium text-(--toast-title-tone)",
        className,
      )}
      {...props}
    />
  );
}

function ToastDescription({
  className,
  ...props
}: ToastPrimitive.Description.Props) {
  return (
    <ToastPrimitive.Description
      data-slot="toast-description"
      className={cn(
        "text-sm text-muted-foreground first:leading-5 first:font-medium first:text-(--toast-title-tone)",
        className,
      )}
      {...props}
    />
  );
}

function ToastAction({
  className,
  render = <Button />,
  ...props
}: ToastPrimitive.Action.Props) {
  return (
    <ToastPrimitive.Action
      data-slot="toast-action"
      render={render}
      className={cn(
        "col-start-2 row-start-2 justify-self-start group-not-has-data-[slot=toast-indicator]/toast:col-start-1 sm:col-start-3 sm:row-start-1 sm:group-not-has-data-[slot=toast-indicator]/toast:col-start-2",
        className,
      )}
      {...props}
    />
  );
}

// HeroUI's small close button: hangs off the top corner and appears while the
// pointer is over the toast.
function ToastClose({
  className,
  children,
  ...props
}: ToastPrimitive.Close.Props) {
  const t = useTranslations("ui.toast");
  return (
    <ToastPrimitive.Close
      data-slot="toast-close"
      aria-label={t("close")}
      className={cn(
        "pointer-events-none absolute -end-1 -top-1 isolate inline-flex size-5 origin-center transform-gpu items-center justify-center rounded-xl border-border bg-default text-muted-foreground opacity-0 no-highlight outline-none select-none [transition:opacity_150ms_var(--ease-smooth),scale_250ms_var(--ease-out-quart),background-color_100ms_var(--ease-out)] hover:bg-default focus-visible:pointer-events-auto focus-visible:opacity-100 focus-visible:focus-ring active:scale-[0.93] motion-reduce:transition-none sm:border sm:bg-overlay [&_svg]:pointer-events-none [&_svg]:size-3.5 [&_svg]:shrink-0 sm:[&_svg]:size-3",
        "group-hover/toast:pointer-events-auto group-hover/toast:opacity-100 group-data-ending-style/toast:pointer-events-none group-data-ending-style/toast:opacity-0",
        className,
      )}
      {...props}
    >
      {children ?? <XIcon aria-hidden="true" />}
    </ToastPrimitive.Close>
  );
}

function ToastStatusIcon({ type }: { type: string | undefined }) {
  if (type === "loading") {
    return <Spinner aria-hidden="true" className="size-4" />;
  }
  if (type === "success") {
    return <CircleCheckIcon aria-hidden="true" />;
  }
  if (type === "warning") {
    return <TriangleAlertIcon aria-hidden="true" />;
  }
  if (type === "error" || type === "danger") {
    return <CircleAlertIcon aria-hidden="true" />;
  }
  return <InfoIcon aria-hidden="true" />;
}

// The status icon in a 24px box (16px icon, 4px padding). When a loading toast
// settles, the new icon fades and scales in (skipped on first paint).
function ToastIndicator({
  type,
  children,
}: {
  type: string | undefined;
  children?: React.ReactNode;
}) {
  const [initialType] = React.useState(type);
  const swapped = type !== initialType && type !== "loading";

  return (
    <span
      data-slot="toast-indicator"
      data-swapped={swapped ? "" : undefined}
      className={cn(
        "col-start-1 row-start-1 flex shrink-0 items-center justify-center p-1 text-(--toast-indicator-tone) select-none [&_svg]:pointer-events-none [&_svg:not([class*='size-'])]:size-4",
        "data-swapped:[&>svg]:animate-[toast-indicator-fade_150ms_var(--ease-out-fluid),toast-indicator-scale_200ms_var(--ease-out-fluid)] motion-reduce:[&>svg]:animate-none",
      )}
    >
      {children ?? <ToastStatusIcon key={type} type={type} />}
    </span>
  );
}

function ToastList({ placement }: { placement: ToastPlacement }) {
  const { toasts } = ToastPrimitive.useToastManager<ToastData>();
  const frontIndex = toasts.findIndex(
    (item) => item.transitionStatus !== "ending" && !item.limited,
  );
  const swipeDirection: ToastPrimitive.Root.Props["swipeDirection"] =
    placement.startsWith("top") ? ["up", "right"] : ["down", "right"];

  return toasts.map((toastItem, index) => {
    const frontmost =
      toastItem.transitionStatus === "ending"
        ? index === 0
        : index === frontIndex;
    const indicator = toastItem.data?.indicator;

    return (
      <Toast
        key={toastItem.id}
        toast={toastItem}
        swipeDirection={swipeDirection}
        data-frontmost={frontmost ? "" : undefined}
      >
        <ToastContent>
          {indicator === null ? null : (
            <ToastIndicator type={toastItem.type}>{indicator}</ToastIndicator>
          )}
          <div
            data-slot="toast-body"
            className="col-start-2 row-start-1 flex min-w-0 flex-col items-start self-center group-not-has-data-[slot=toast-indicator]/toast:col-start-1"
          >
            <ToastTitle />
            <ToastDescription />
          </div>
          <ToastAction />
        </ToastContent>
        <ToastClose />
      </Toast>
    );
  });
}

function Toaster({
  children,
  toastManager = toast,
  timeout = 4000,
  placement = "bottom",
  expanded = false,
  ...props
}: ToastPrimitive.Provider.Props & {
  placement?: ToastPlacement;
  /** Keep the stack fanned out instead of collapsed. */
  expanded?: boolean;
}) {
  return (
    <ToastProvider toastManager={toastManager} timeout={timeout} {...props}>
      {children}
      <ToastPortal>
        <ToastViewport placement={placement} expanded={expanded}>
          <ToastList placement={placement} />
        </ToastViewport>
      </ToastPortal>
    </ToastProvider>
  );
}

const createToastManager = ToastPrimitive.createToastManager;
const useToastManager = ToastPrimitive.useToastManager;

export {
  createToastManager,
  Toast,
  ToastAction,
  ToastClose,
  ToastContent,
  ToastDescription,
  Toaster,
  ToastPortal,
  ToastProvider,
  ToastTitle,
  ToastViewport,
  toast,
  useToastManager,
};
