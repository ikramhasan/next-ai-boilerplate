"use client";

import { cn } from "cn";
import { useLocale } from "next-intl";
import * as React from "react";
import type { TooltipValueType } from "recharts";
import * as RechartsPrimitive from "recharts";
import { intlLocale } from "@/i18n/config";

// shadcn's chart wrapper with HeroUI Pro's chart look: 10px muted axis ticks
// without axis or tick lines, solid grid hairlines in the muted color at
// 15%, a soft default-colored cursor band, and an overlay-card tooltip.
// Series colors come from `--chart-1`…`--chart-5` (globals.css): a
// categorical order checked for color-blind separation in both themes, so
// assign them in order, never cycled.

// Format: { THEME_NAME: CSS_SELECTOR }
const THEMES = { light: "", dark: ".dark" } as const;

const INITIAL_DIMENSION = { width: 320, height: 200 } as const;
type TooltipNameType = number | string;

export type ChartConfig = Record<
  string,
  {
    label?: React.ReactNode;
    icon?: React.ComponentType;
  } & (
    | { color?: string; theme?: never }
    | { color?: never; theme: Record<keyof typeof THEMES, string> }
  )
>;

type ChartContextProps = {
  config: ChartConfig;
};

const ChartContext = React.createContext<ChartContextProps | null>(null);

function useChart() {
  const context = React.useContext(ChartContext);

  if (!context) {
    throw new Error("useChart must be used within a <ChartContainer />");
  }

  return context;
}

function ChartContainer({
  id,
  className,
  children,
  config,
  initialDimension = INITIAL_DIMENSION,
  ...props
}: React.ComponentProps<"div"> & {
  config: ChartConfig;
  children: React.ComponentProps<
    typeof RechartsPrimitive.ResponsiveContainer
  >["children"];
  initialDimension?: {
    width: number;
    height: number;
  };
}) {
  const uniqueId = React.useId();
  const chartId = `chart-${id ?? uniqueId.replace(/:/g, "")}`;

  return (
    <ChartContext.Provider value={{ config }}>
      <div
        data-slot="chart"
        data-chart={chartId}
        className={cn(
          "flex aspect-video justify-center text-xs",
          // Axes: 10px muted ticks, no axis or tick lines (HeroUI Pro).
          "[&_.recharts-cartesian-axis-tick_text]:fill-muted-foreground [&_.recharts-cartesian-axis-tick_text]:text-[10px] [&_.recharts-cartesian-axis-tick_text]:tabular-nums [&_.recharts-cartesian-axis-line]:stroke-transparent [&_.recharts-cartesian-axis-tick-line]:stroke-transparent",
          // Grid and polar grid: solid muted hairlines at 15% opacity.
          "[&_.recharts-cartesian-grid_line]:stroke-muted-foreground/15 [&_.recharts-polar-grid_[stroke='#ccc']]:stroke-muted-foreground/15 [&_.recharts-reference-line_[stroke='#ccc']]:stroke-muted-foreground",
          // Cursor: a soft fill behind the hovered band, a hairline on lines.
          "[&_.recharts-rectangle.recharts-tooltip-cursor]:fill-default/70 [&_.recharts-curve.recharts-tooltip-cursor]:stroke-muted-foreground/40",
          // Markers and sectors ring in the surface color, not white.
          "[&_.recharts-dot[stroke='#fff']]:stroke-surface [&_.recharts-sector[stroke='#fff']]:stroke-surface [&_.recharts-radial-bar-background-sector]:fill-default",
          // Keyboard focus lands on the chart surface (Recharts' a11y layer).
          "[&_.recharts-layer]:outline-hidden [&_.recharts-sector]:outline-hidden [&_.recharts-surface]:rounded-md [&_.recharts-surface]:outline-hidden [&_.recharts-surface:focus-visible]:focus-ring",
          className,
        )}
        {...props}
      >
        <ChartStyle id={chartId} config={config} />
        <RechartsPrimitive.ResponsiveContainer
          initialDimension={initialDimension}
        >
          {children}
        </RechartsPrimitive.ResponsiveContainer>
      </div>
    </ChartContext.Provider>
  );
}

// The chart's colors reach the page as CSS text in a <style> element, so
// everything interpolated into it is checked against a strict pattern and
// dropped when it does not match: config that ever carries user input
// cannot close the declaration, the rule or the element, or load anything.
// Keys become custom property names, the id an attribute selector value.
const SAFE_IDENT = /^[A-Za-z0-9_-]+$/;
// A hex color, a named color, or a color function (or `var()`) whose
// arguments are plain values: no `;`, braces, quotes, `<`, `\`, `:` or `@`.
const SAFE_COLOR =
  /^(?:#[0-9a-f]{3,8}|[a-z]+|(?:rgba?|hsla?|hwb|lab|lch|oklab|oklch|color|color-mix|light-dark|var)\([a-z0-9\s.,%/#()+-]*\))$/i;
const UNSAFE_IN_COLOR = /url|image|expression|\/\//i;

function isSafeChartColor(value: unknown): value is string {
  return (
    typeof value === "string" &&
    value.length <= 200 &&
    SAFE_COLOR.test(value) &&
    !UNSAFE_IN_COLOR.test(value)
  );
}

function chartStyleCss(id: string, config: ChartConfig): string | null {
  if (!SAFE_IDENT.test(id)) {
    return null;
  }
  const colorConfig = Object.entries(config).filter(
    ([key, config]) => SAFE_IDENT.test(key) && (config.theme ?? config.color),
  );
  if (!colorConfig.length) {
    return null;
  }
  return Object.entries(THEMES)
    .map(
      ([theme, prefix]) => `
${prefix} [data-chart=${id}] {
${colorConfig
  .map(([key, itemConfig]) => {
    const color =
      itemConfig.theme?.[theme as keyof typeof itemConfig.theme] ??
      itemConfig.color;
    return isSafeChartColor(color) ? `  --color-${key}: ${color};` : null;
  })
  .filter((line) => line !== null)
  .join("\n")}
}
`,
    )
    .join("\n");
}

const ChartStyle = ({ id, config }: { id: string; config: ChartConfig }) => {
  const css = chartStyleCss(id, config);
  if (!css) {
    return null;
  }
  return <style dangerouslySetInnerHTML={{ __html: css }} />;
};

const ChartTooltip = RechartsPrimitive.Tooltip;

// HeroUI Pro ChartTooltip: an overlay card (12px radius, overlay shadow) with
// an optional muted 12px header (the x value), then one row per series: an
// 8px dot (or a 4×12px pill for `line`), the muted series name filling the
// row, and the value in 12px semibold foreground, tabular.
function ChartTooltipContent({
  active,
  payload,
  className,
  indicator = "dot",
  hideLabel = false,
  hideIndicator = false,
  label,
  labelFormatter,
  labelClassName,
  formatter,
  color,
  nameKey,
  labelKey,
  valueFormatter,
}: React.ComponentProps<typeof RechartsPrimitive.Tooltip> &
  React.ComponentProps<"div"> & {
    hideLabel?: boolean;
    hideIndicator?: boolean;
    indicator?: "line" | "dot" | "dashed";
    nameKey?: string;
    labelKey?: string;
    /** Formats each row's value (the row keeps its indicator and name). */
    valueFormatter?: (value: TooltipValueType) => React.ReactNode;
  } & Omit<
    RechartsPrimitive.DefaultTooltipContentProps<
      TooltipValueType,
      TooltipNameType
    >,
    "accessibilityLayer"
  >) {
  const { config } = useChart();
  const locale = useLocale();

  if (!active || !payload?.length) {
    return null;
  }

  const tooltipLabel = (() => {
    if (hideLabel) {
      return null;
    }
    const [item] = payload;
    const key = `${labelKey ?? item?.dataKey ?? item?.name ?? "value"}`;
    const itemConfig = getPayloadConfigFromPayload(config, item, key);
    const value =
      !labelKey && typeof label === "string"
        ? (config[label]?.label ?? label)
        : itemConfig?.label;
    const content = labelFormatter ? labelFormatter(value, payload) : value;
    if (!content) {
      return null;
    }
    return (
      <div
        data-slot="chart-tooltip-header"
        className={cn(
          "font-medium text-muted-foreground tabular-nums",
          labelClassName,
        )}
      >
        {content}
      </div>
    );
  })();

  return (
    <div
      data-slot="chart-tooltip"
      className={cn(
        "grid min-w-36 items-start gap-1.5 rounded-xl bg-overlay px-3 py-2 text-xs text-overlay-foreground shadow-overlay",
        className,
      )}
    >
      {tooltipLabel}
      <div className="grid gap-1.5">
        {payload
          .filter((item) => item.type !== "none")
          .map((item, index) => {
            const key = `${nameKey ?? item.name ?? item.dataKey ?? "value"}`;
            const itemConfig = getPayloadConfigFromPayload(config, item, key);
            const indicatorColor = color ?? item.payload?.fill ?? item.color;

            return (
              <div
                key={`${item.dataKey ?? item.name ?? index}`}
                data-slot="chart-tooltip-item"
                className="flex w-full items-center gap-2 [&>svg]:size-3 [&>svg]:text-muted-foreground"
              >
                {formatter && item?.value !== undefined && item.name ? (
                  formatter(item.value, item.name, item, index, item.payload)
                ) : (
                  <>
                    {itemConfig?.icon ? (
                      <itemConfig.icon />
                    ) : (
                      !hideIndicator && (
                        <span
                          data-slot="chart-tooltip-indicator"
                          aria-hidden
                          className={cn("shrink-0", {
                            "size-2 rounded-full bg-(--indicator)":
                              indicator === "dot",
                            "h-3 w-1 rounded-full bg-(--indicator)":
                              indicator === "line",
                            "h-3 w-0 border-s-[1.5px] border-dashed border-(--indicator)":
                              indicator === "dashed",
                          })}
                          style={
                            {
                              "--indicator": indicatorColor,
                            } as React.CSSProperties
                          }
                        />
                      )
                    )}
                    <span className="flex-1 whitespace-nowrap text-muted-foreground">
                      {itemConfig?.label ?? item.name}
                    </span>
                    {item.value != null && (
                      <span className="font-semibold whitespace-nowrap text-foreground tabular-nums">
                        {valueFormatter
                          ? valueFormatter(item.value)
                          : typeof item.value === "number"
                            ? item.value.toLocaleString(intlLocale(locale))
                            : String(item.value)}
                      </span>
                    )}
                  </>
                )}
              </div>
            );
          })}
      </div>
    </div>
  );
}

const ChartLegend = RechartsPrimitive.Legend;

// Matches WidgetLegendItem: 10px dots 6px from a 12px muted label, 12px
// between items.
function ChartLegendContent({
  className,
  hideIcon = false,
  payload,
  verticalAlign = "bottom",
  nameKey,
}: React.ComponentProps<"div"> & {
  hideIcon?: boolean;
  nameKey?: string;
} & RechartsPrimitive.DefaultLegendContentProps) {
  const { config } = useChart();

  if (!payload?.length) {
    return null;
  }

  return (
    <div
      data-slot="chart-legend"
      className={cn(
        "flex flex-wrap items-center justify-center gap-x-3 gap-y-1",
        verticalAlign === "top" ? "pb-3" : "pt-3",
        className,
      )}
    >
      {payload
        .filter((item) => item.type !== "none")
        .map((item) => {
          const key = `${nameKey ?? item.dataKey ?? "value"}`;
          const itemConfig = getPayloadConfigFromPayload(config, item, key);

          return (
            <div
              key={key}
              className="flex items-center gap-1.5 text-xs text-muted-foreground [&>svg]:size-3 [&>svg]:text-muted-foreground"
            >
              {itemConfig?.icon && !hideIcon ? (
                <itemConfig.icon />
              ) : (
                <span
                  aria-hidden
                  className="size-2.5 shrink-0 rounded-full"
                  style={{ backgroundColor: item.color }}
                />
              )}
              {itemConfig?.label}
            </div>
          );
        })}
    </div>
  );
}

function getPayloadConfigFromPayload(
  config: ChartConfig,
  payload: unknown,
  key: string,
) {
  if (typeof payload !== "object" || payload === null) {
    return undefined;
  }

  const payloadPayload =
    "payload" in payload &&
    typeof payload.payload === "object" &&
    payload.payload !== null
      ? payload.payload
      : undefined;

  let configLabelKey: string = key;

  if (
    key in payload &&
    typeof payload[key as keyof typeof payload] === "string"
  ) {
    configLabelKey = payload[key as keyof typeof payload] as string;
  } else if (
    payloadPayload &&
    key in payloadPayload &&
    typeof payloadPayload[key as keyof typeof payloadPayload] === "string"
  ) {
    configLabelKey = payloadPayload[
      key as keyof typeof payloadPayload
    ] as string;
  }

  return configLabelKey in config ? config[configLabelKey] : config[key];
}

export {
  ChartContainer,
  ChartLegend,
  ChartLegendContent,
  ChartStyle,
  ChartTooltip,
  ChartTooltipContent,
  chartStyleCss,
};
