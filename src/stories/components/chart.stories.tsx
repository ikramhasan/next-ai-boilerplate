import type { ReactNode } from "react";
import {
  Bar,
  BarChart,
  CartesianGrid,
  Line,
  LineChart,
  XAxis,
  YAxis,
} from "recharts";
import type { StoryFile } from "@/components/storyboard/types";
import {
  type ChartConfig,
  ChartContainer,
  ChartLegend,
  ChartLegendContent,
  ChartTooltip,
  ChartTooltipContent,
} from "@/components/ui/chart";

const WEEK = ["Mon", "Tue", "Wed", "Thu", "Fri", "Sat", "Sun"] as const;

const DATA = WEEK.map((day, index) => ({
  day,
  input: [420, 610, 380, 720, 560, 180, 140][index] ?? 0,
  cacheRead: [1800, 2400, 1500, 3100, 2600, 700, 500][index] ?? 0,
  cacheWrite: [260, 300, 210, 420, 330, 90, 60][index] ?? 0,
  output: [380, 520, 300, 640, 470, 150, 120][index] ?? 0,
}));

// The categorical tokens, in order: never cycled, never re-ranked.
const config = {
  input: { label: "Uncached input", color: "var(--chart-1)" },
  cacheRead: { label: "Cache reads", color: "var(--chart-2)" },
  cacheWrite: { label: "Cache writes", color: "var(--chart-3)" },
  output: { label: "Output", color: "var(--chart-4)" },
} satisfies ChartConfig;

const SERIES = Object.keys(config) as (keyof typeof config)[];

const axis = { tickLine: false, axisLine: false, tickMargin: 8 } as const;

function Frame({ children }: { children: ReactNode }) {
  return (
    <div className="w-full max-w-[560px] rounded-xl bg-surface p-4 shadow-surface">
      {children}
    </div>
  );
}

function BarStory() {
  return (
    <Frame>
      <ChartContainer config={config} className="aspect-auto h-56 w-full">
        <BarChart data={DATA} margin={{ top: 8, right: 8, left: 0 }}>
          <CartesianGrid vertical={false} />
          <XAxis dataKey="day" {...axis} />
          <YAxis width={44} {...axis} />
          <ChartTooltip content={<ChartTooltipContent indicator="line" />} />
          <Bar
            dataKey="output"
            fill="var(--color-output)"
            radius={[4, 4, 0, 0]}
            maxBarSize={24}
          />
        </BarChart>
      </ChartContainer>
    </Frame>
  );
}

function StackedStory() {
  return (
    <Frame>
      <ChartContainer config={config} className="aspect-auto h-64 w-full">
        <BarChart data={DATA} margin={{ top: 8, right: 8, left: 0 }}>
          <CartesianGrid vertical={false} />
          <XAxis dataKey="day" {...axis} />
          <YAxis width={44} {...axis} />
          <ChartTooltip content={<ChartTooltipContent indicator="line" />} />
          <ChartLegend content={<ChartLegendContent />} itemSorter={null} />
          {SERIES.map((key, index) => (
            <Bar
              key={key}
              dataKey={key}
              stackId="tokens"
              fill={`var(--color-${key})`}
              stroke="var(--surface)"
              strokeWidth={1}
              radius={index === SERIES.length - 1 ? [4, 4, 0, 0] : 0}
              maxBarSize={24}
            />
          ))}
        </BarChart>
      </ChartContainer>
    </Frame>
  );
}

function LineStory() {
  return (
    <Frame>
      <ChartContainer config={config} className="aspect-auto h-56 w-full">
        <LineChart data={DATA} margin={{ top: 8, right: 8, left: 0 }}>
          <CartesianGrid vertical={false} />
          <XAxis dataKey="day" {...axis} />
          <YAxis width={44} {...axis} />
          <ChartTooltip content={<ChartTooltipContent />} />
          <ChartLegend content={<ChartLegendContent />} itemSorter={null} />
          <Line
            dataKey="input"
            stroke="var(--color-input)"
            strokeWidth={2}
            dot={false}
          />
          <Line
            dataKey="output"
            stroke="var(--color-output)"
            strokeWidth={2}
            dot={false}
          />
        </LineChart>
      </ChartContainer>
    </Frame>
  );
}

// The tooltip card on its own, as Recharts renders it on hover or focus.
function TooltipStory() {
  const row = DATA[3];
  const payload = SERIES.map((key) => ({
    dataKey: key,
    graphicalItemId: key,
    name: key,
    value: row?.[key] ?? 0,
    color: config[key].color,
    payload: row,
    type: undefined,
  }));
  return (
    <ChartContainer
      config={config}
      className="aspect-auto h-44 w-full max-w-[640px]"
    >
      <div className="flex w-max items-start gap-6">
        {(["dot", "line", "dashed"] as const).map((indicator) => (
          <ChartTooltipContent
            key={indicator}
            active
            label="Thu"
            indicator={indicator}
            payload={payload}
            valueFormatter={(value) => `${Number(value).toLocaleString()} tok`}
          />
        ))}
      </div>
    </ChartContainer>
  );
}

export const stories: StoryFile = {
  description:
    "shadcn's Recharts wrapper with HeroUI Pro's chart look: 10px muted ticks without axis lines, 15% muted grid hairlines, a soft cursor band and an overlay-card tooltip. Series take `--chart-1`…`--chart-5` in order, a palette checked for color-blind separation in light and dark. Focus a chart and use the arrow keys to move the tooltip.",
  stories: [
    { name: "Bar", render: BarStory },
    {
      name: "Stacked bar",
      description:
        "Four series in chart-color order with a 2px surface gap between segments and a legend.",
      render: StackedStory,
    },
    { name: "Line", render: LineStory },
    {
      name: "Tooltip",
      description: "Dot, line and dashed indicators, with a value formatter.",
      render: TooltipStory,
    },
  ],
};
