import { Slider as SliderPrimitive } from "@base-ui/react/slider";
import { cn } from "cn";
import { useLocale } from "next-intl";
import type * as React from "react";
import { intlLocale } from "@/i18n/config";

type SliderMark = { value: number; label?: React.ReactNode };

// HeroUI slider: a 20px default-colored track with 12px transparent end caps,
// so the 28×20 primary thumb (a white 24×16 pill inside) stays on the track at
// both ends. The thumb's pill shrinks to 90% while dragging. Optional `steps`
// draw a dot per step and `marks` label values under the track.
function Slider({
  className,
  children,
  defaultValue,
  value,
  min = 0,
  max = 100,
  step = 1,
  orientation = "horizontal",
  steps = false,
  marks,
  formatMark,
  locale,
  ...props
}: SliderPrimitive.Root.Props & {
  /** Show a dot at every step. */
  steps?: boolean;
  /** Label values along the track. */
  marks?: readonly (number | SliderMark)[];
  /** Formats marks that have no label. */
  formatMark?: (value: number) => React.ReactNode;
}) {
  const _values = Array.isArray(value)
    ? value
    : Array.isArray(defaultValue)
      ? defaultValue
      : [typeof value === "number" ? value : (defaultValue ?? min)];
  const vertical = orientation === "vertical";
  // Values (and the thumb's aria-valuetext) in the page's language.
  const appLocale = useLocale();
  const numberLocale = locale ?? intlLocale(appLocale);
  const range = max - min;
  const stepValues =
    steps && step > 0 && range > 0 && range / step <= 1000
      ? Array.from(
          { length: Math.floor(range / step + 1e-9) + 1 },
          (_, i) => min + i * step,
        )
      : [];
  const markItems = (marks ?? [])
    .map((mark) => (typeof mark === "number" ? { value: mark } : mark))
    .filter(
      (mark) =>
        Number.isFinite(mark.value) && mark.value >= min && mark.value <= max,
    );
  const percent = (v: number) => (range > 0 ? ((v - min) / range) * 100 : 0);
  const isFilled = (v: number, values: readonly number[]) => {
    const first = values[0] ?? min;
    const last = values[values.length - 1] ?? min;
    return values.length > 1 ? v >= first && v <= last : v <= first;
  };

  const renderSteps = (values: readonly number[]) =>
    stepValues.length > 0 && (
      <div
        aria-hidden="true"
        data-slot="slider-steps"
        className="pointer-events-none absolute inset-0 z-1"
      >
        {stepValues.map((v) => (
          <span
            key={v}
            data-slot="slider-step"
            data-filled={isFilled(v, values) || undefined}
            className={cn(
              "absolute size-[3px] rounded-full bg-muted-foreground/25 data-filled:bg-primary-foreground/25",
              vertical
                ? "left-1/2 -translate-x-1/2 translate-y-1/2"
                : "top-1/2 -translate-x-1/2 -translate-y-1/2 rtl:translate-x-1/2",
            )}
            style={
              vertical
                ? { bottom: `${percent(v)}%` }
                : { insetInlineStart: `${percent(v)}%` }
            }
          />
        ))}
      </div>
    );
  const renderMarks = (values: readonly number[]) =>
    markItems.length > 0 && (
      <div
        data-slot="slider-marks"
        className={cn(
          "relative grid grid-cols-[minmax(0,1fr)]",
          vertical
            ? "my-3 grid-cols-[max-content] grid-rows-[minmax(0,1fr)]"
            : "mx-3",
        )}
      >
        {markItems.map((mark) => (
          <div
            key={mark.value}
            data-slot="slider-mark"
            data-filled={isFilled(mark.value, values) || undefined}
            className={cn(
              "relative col-start-1 row-start-1 w-max text-xs text-muted-foreground tabular-nums [transition:color_200ms_var(--ease-smooth)] data-filled:text-foreground motion-reduce:transition-none",
              vertical
                ? "translate-y-1/2 self-end"
                : "-translate-x-1/2 justify-self-start rtl:translate-x-1/2",
            )}
            style={
              vertical
                ? { bottom: `${percent(mark.value)}%` }
                : { insetInlineStart: `${percent(mark.value)}%` }
            }
          >
            {mark.label ??
              formatMark?.(mark.value) ??
              mark.value.toLocaleString(numberLocale)}
          </div>
        ))}
      </div>
    );

  return (
    <SliderPrimitive.Root
      className={cn(
        "group/slider grid gap-1 data-disabled:status-disabled",
        vertical
          ? "h-full grid-cols-1 grid-rows-[auto_minmax(0,1fr)_auto] justify-items-center gap-2 [&>[data-slot=slider-label]]:order-last"
          : "w-full grid-cols-[1fr_auto]",
        className,
      )}
      data-slot="slider"
      defaultValue={defaultValue}
      value={value}
      min={min}
      max={max}
      step={step}
      orientation={orientation}
      locale={numberLocale}
      {...props}
    >
      {children}
      <SliderPrimitive.Control
        data-slot="slider-control"
        render={(controlProps, state) => (
          <div {...controlProps}>
            {controlProps.children}
            {renderMarks(state.values)}
          </div>
        )}
        className={cn(
          "relative flex touch-none select-none",
          vertical
            ? "h-full min-h-40 flex-row justify-center gap-2"
            : "col-span-full w-full flex-col gap-1",
        )}
      >
        <SliderPrimitive.Track
          data-slot="slider-track"
          render={(trackProps, state) => (
            <div {...trackProps}>
              {trackProps.children}
              {renderSteps(state.values)}
            </div>
          )}
          className="relative rounded-xl bg-default select-none data-horizontal:h-5 data-horizontal:w-full data-horizontal:border-x-12 data-horizontal:border-x-transparent data-vertical:h-full data-vertical:w-5 data-vertical:border-y-12 data-vertical:border-y-transparent"
        >
          <SliderPrimitive.Indicator
            data-slot="slider-range"
            className="pointer-events-none bg-primary select-none data-horizontal:h-full data-vertical:w-full before:absolute before:bg-primary before:content-[''] data-horizontal:before:inset-y-0 data-horizontal:before:-start-3 data-horizontal:before:w-3 data-horizontal:before:rounded-s-xl data-vertical:before:inset-x-0 data-vertical:before:-bottom-3 data-vertical:before:h-3 data-vertical:before:rounded-b-xl"
          />
          {Array.from({ length: _values.length }, (_, index) => (
            <SliderPrimitive.Thumb
              data-slot="slider-thumb"
              key={index}
              index={_values.length > 1 ? index : undefined}
              className="z-2 flex cursor-grab items-center justify-center rounded-xl bg-primary no-highlight select-none [transition:background-color_250ms_var(--ease-smooth),transform_250ms_var(--ease-out),box-shadow_150ms_var(--ease-out)] after:relative after:z-10 after:origin-center after:rounded-lg after:bg-primary-foreground after:shadow-field after:transition-all after:content-[''] has-[:focus-visible]:z-10 has-[:focus-visible]:focus-ring data-dragging:cursor-grabbing data-dragging:after:scale-90 data-disabled:cursor-default data-horizontal:h-full data-horizontal:w-7 data-horizontal:after:h-4 data-horizontal:after:w-6 data-vertical:h-7 data-vertical:w-full data-vertical:after:h-6 data-vertical:after:w-4 motion-reduce:transition-none motion-reduce:after:transition-none motion-reduce:data-dragging:after:scale-100"
            />
          ))}
        </SliderPrimitive.Track>
      </SliderPrimitive.Control>
    </SliderPrimitive.Root>
  );
}

function SliderLabel({ className, ...props }: SliderPrimitive.Label.Props) {
  return (
    <SliderPrimitive.Label
      data-slot="slider-label"
      className={cn("w-fit text-sm font-medium", className)}
      {...props}
    />
  );
}

function SliderValue({ className, ...props }: SliderPrimitive.Value.Props) {
  return (
    <SliderPrimitive.Value
      data-slot="slider-value"
      className={cn(
        "text-sm font-medium tabular-nums group-data-horizontal/slider:col-start-2 group-data-horizontal/slider:justify-self-end group-data-vertical/slider:order-first",
        className,
      )}
      {...props}
    />
  );
}

export { Slider, SliderLabel, SliderValue };
