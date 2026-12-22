import { ArrowDown, ArrowUp } from "lucide-react";
import { Fragment, useId } from "react";
import {
  Area,
  AreaChart,
  Bar,
  BarChart,
  CartesianGrid,
  Cell,
  Line,
  LineChart,
  Pie,
  PieChart,
  XAxis,
  YAxis,
} from "recharts";
import type { StoryFile } from "@/components/storyboard/types";
import { Badge } from "@/components/ui/badge";
import {
  type ChartConfig,
  ChartContainer,
  ChartTooltip,
  ChartTooltipContent,
} from "@/components/ui/chart";
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@/components/ui/table";
import {
  Widget,
  WidgetContent,
  WidgetDescription,
  WidgetHeader,
  WidgetLegend,
  WidgetLegendItem,
  WidgetTitle,
} from "@/components/ui/widget";

// HeroUI's chart palette: shades of the brand color, 0.12 lightness apart.
// Our `--chart-*` tokens are still shadcn greys (charts get restyled later),
// so the stories derive the same shades from `--primary` here.
const SERIES = {
  darkest: "oklch(from var(--primary) calc(l - 0.24) c h)",
  dark: "oklch(from var(--primary) calc(l - 0.12) c h)",
  base: "var(--primary)",
  light: "oklch(from var(--primary) calc(l + 0.12) c h)",
} as const;

const MONTHS = [
  "Jan",
  "Feb",
  "Mar",
  "Apr",
  "May",
  "Jun",
  "Jul",
  "Aug",
  "Sep",
  "Oct",
  "Nov",
  "Dec",
] as const;

const SEPTEMBER = Array.from(
  { length: 30 },
  (_, i) => `09/${String(i + 1).padStart(2, "0")}`,
);
// Every third day, starting on the 3rd, like HeroUI's axis.
const SEPTEMBER_TICKS = SEPTEMBER.filter((_, i) => i % 3 === 2);

function compact(value: number) {
  return value >= 1000 ? `${Math.round(value / 1000)}k` : String(value);
}

const axisProps = {
  tickLine: false,
  axisLine: false,
  tickMargin: 8,
} as const;

/* ----------------------------------------------------------------------------
 * Usage: tokens over time
 * ------------------------------------------------------------------------- */

const INPUT_TOKENS = [
  34.6, 80, 130, 140, 14.6, 50, 64.6, 70, 60, 40, 54.6, 74.6, 50, 44.6, 90,
  94.6, 110, 60, 54.6, 70, 60, 54.6, 64.6, 50, 44.6, 54.6, 40, 34.6, 30, 27.7,
];
const OUTPUT_TOKENS = [
  22.3, 34.6, 47.7, 50, 4.6, 30, 34.6, 40, 44.6, 14.6, 27.7, 34.6, 30, 24.6, 40,
  44.6, 47.7, 30, 24.6, 20, 22.3, 17.7, 24.6, 14.6, 17.7, 20, 14.6, 12.3, 10,
  7.7,
];

const TOKENS = SEPTEMBER.map((date, i) => ({
  date,
  input: Math.round((INPUT_TOKENS[i] ?? 0) * 1000),
  output: Math.round((OUTPUT_TOKENS[i] ?? 0) * 1000),
}));

const tokensConfig = {
  input: { label: "Input", color: SERIES.light },
  output: { label: "Output", color: SERIES.darkest },
} satisfies ChartConfig;

function UsageStory() {
  return (
    <Widget className="w-full max-w-[520px]">
      <WidgetHeader>
        <WidgetTitle>Tokens Over Time</WidgetTitle>
        <WidgetLegend>
          <WidgetLegendItem color={tokensConfig.input.color}>
            Input
          </WidgetLegendItem>
          <WidgetLegendItem color={tokensConfig.output.color}>
            Output
          </WidgetLegendItem>
        </WidgetLegend>
      </WidgetHeader>
      <WidgetContent>
        <ChartContainer
          config={tokensConfig}
          className="aspect-auto h-[220px] w-full"
        >
          <LineChart data={TOKENS} margin={{ top: 8, right: 8, left: 0 }}>
            <CartesianGrid vertical={false} />
            <XAxis dataKey="date" ticks={SEPTEMBER_TICKS} {...axisProps} />
            <YAxis
              width={40}
              domain={[0, 140000]}
              ticks={[0, 35000, 70000, 105000, 140000]}
              tickFormatter={compact}
              {...axisProps}
            />
            <ChartTooltip content={<ChartTooltipContent indicator="dot" />} />
            <Line
              dataKey="input"
              type="monotone"
              stroke="var(--color-input)"
              strokeWidth={2}
              dot={false}
            />
            <Line
              dataKey="output"
              type="monotone"
              stroke="var(--color-output)"
              strokeWidth={2}
              dot={false}
            />
          </LineChart>
        </ChartContainer>
      </WidgetContent>
    </Widget>
  );
}

/* ----------------------------------------------------------------------------
 * Trend chips and KPI tiles (HeroUI's TrendChip and KPI are separate Pro
 * components; these are plain markup on our Badge and tokens)
 * ------------------------------------------------------------------------- */

function TrendChip({
  value,
  trend,
  suffix,
  soft = false,
}: {
  value: string;
  trend: "up" | "down";
  suffix?: string;
  soft?: boolean;
}) {
  const Icon = trend === "up" ? ArrowUp : ArrowDown;
  return (
    <Badge
      size="sm"
      variant={soft ? "soft" : "tertiary"}
      color={trend === "up" ? "success" : "danger"}
    >
      <Icon aria-label={trend === "up" ? "Up" : "Down"} />
      <span className="tabular-nums">{value}</span>
      {suffix ? (
        <span className="-ms-0.5 text-muted-foreground">{suffix}</span>
      ) : null}
    </Badge>
  );
}

const SPARK_UP = [21, 24, 20, 29, 27, 31, 35, 34, 38, 42, 41, 45];
const SPARK_DOWN = [45, 42, 43, 38, 41, 36, 35, 34, 31, 29, 31, 28];

function Sparkline({
  data,
  color,
  label,
}: {
  data: readonly number[];
  color: string;
  label: string;
}) {
  const gradientId = `spark-${useId().replace(/:/g, "")}`;
  return (
    <ChartContainer
      config={{ value: { label, color } }}
      className="aspect-auto h-[60px] w-full"
      initialDimension={{ width: 120, height: 60 }}
    >
      <AreaChart
        data={data.map((value, i) => ({ i, value }))}
        margin={{ top: 4, right: 0, bottom: 0, left: 0 }}
      >
        <defs>
          <linearGradient id={gradientId} x1="0" y1="0" x2="0" y2="1">
            <stop
              offset="0%"
              stopColor="var(--color-value)"
              stopOpacity={0.2}
            />
            <stop
              offset="100%"
              stopColor="var(--color-value)"
              stopOpacity={0}
            />
          </linearGradient>
        </defs>
        <YAxis hide domain={["dataMin - 15", "dataMax"]} />
        <Area
          dataKey="value"
          type="monotone"
          stroke="var(--color-value)"
          strokeWidth={1.5}
          fill={`url(#${gradientId})`}
          isAnimationActive={false}
        />
      </AreaChart>
    </ChartContainer>
  );
}

const KPIS = [
  {
    title: "Total Revenue",
    value: "$228,451",
    change: "3.3%",
    trend: "up",
    suffix: "last 30d",
    spark: SPARK_UP,
    color: "var(--primary)",
  },
  {
    title: "Bounce Rate",
    value: "42.3%",
    change: "5.9%",
    trend: "down",
    suffix: "vs last 7d",
    spark: SPARK_DOWN,
    color: "var(--danger)",
  },
  {
    title: "Active Users",
    value: "98K",
    change: "10.9%",
    trend: "up",
    suffix: "this month",
    spark: SPARK_UP,
    color: "var(--success)",
  },
] as const;

function WithKpisStory() {
  return (
    <Widget className="w-full max-w-[900px]">
      <WidgetHeader>
        <WidgetTitle>Key Metrics</WidgetTitle>
        <WidgetDescription>Last 30 days</WidgetDescription>
      </WidgetHeader>
      <WidgetContent>
        <dl className="flex flex-col md:flex-row">
          {KPIS.map((kpi, i) => (
            <Fragment key={kpi.title}>
              {i > 0 ? (
                <span
                  aria-hidden
                  className="mx-4 h-px shrink-0 self-stretch bg-separator md:mx-0 md:my-4 md:h-auto md:w-px"
                />
              ) : null}
              <div className="flex min-w-0 flex-1 flex-col gap-3 p-4">
                <dt className="text-sm font-medium text-muted-foreground">
                  {kpi.title}
                </dt>
                <div className="grid grid-cols-2 items-end gap-x-2">
                  <div className="flex min-w-0 flex-col gap-1">
                    <dd className="text-3xl font-semibold tabular-nums">
                      {kpi.value}
                    </dd>
                    <TrendChip
                      value={kpi.change}
                      trend={kpi.trend}
                      suffix={kpi.suffix}
                    />
                  </div>
                  <Sparkline
                    data={kpi.spark}
                    color={kpi.color}
                    label={kpi.title}
                  />
                </div>
              </div>
            </Fragment>
          ))}
        </dl>
      </WidgetContent>
    </Widget>
  );
}

/* ----------------------------------------------------------------------------
 * With line chart: traffic sources
 * ------------------------------------------------------------------------- */

const ORGANIC = [
  2040, 14940, 8010, 13990, 14940, 8010, 18060, 18060, 19960, 16980, 22000,
  14940,
];
const PAID_ADS = [
  950, 10050, 11950, 13990, 8010, 8960, 11950, 10050, 5020, 11950, 18060, 8960,
];

const TRAFFIC = MONTHS.map((month, i) => ({
  month,
  organic: ORGANIC[i] ?? 0,
  paid: PAID_ADS[i] ?? 0,
}));

const trafficConfig = {
  organic: { label: "Organic", color: SERIES.base },
  paid: { label: "Paid Ads", color: SERIES.darkest },
} satisfies ChartConfig;

function WithLineChartStory() {
  return (
    <Widget className="w-full max-w-[520px]">
      <WidgetHeader>
        <WidgetTitle>Traffic Sources</WidgetTitle>
        <WidgetLegend>
          <WidgetLegendItem color={trafficConfig.organic.color}>
            Organic
          </WidgetLegendItem>
          <WidgetLegendItem color={trafficConfig.paid.color}>
            Paid Ads
          </WidgetLegendItem>
        </WidgetLegend>
      </WidgetHeader>
      <WidgetContent>
        <ChartContainer
          config={trafficConfig}
          className="aspect-auto h-[200px] w-full"
        >
          <LineChart data={TRAFFIC} margin={{ top: 8, right: 8, left: 0 }}>
            <CartesianGrid vertical={false} />
            <XAxis dataKey="month" {...axisProps} />
            <YAxis
              width={36}
              domain={[0, 22000]}
              ticks={[0, 5500, 11000, 16500, 22000]}
              tickFormatter={compact}
              {...axisProps}
            />
            <ChartTooltip content={<ChartTooltipContent indicator="dot" />} />
            <Line
              dataKey="organic"
              type="monotone"
              stroke="var(--color-organic)"
              strokeWidth={2}
              dot={false}
            />
            <Line
              dataKey="paid"
              type="monotone"
              stroke="var(--color-paid)"
              strokeWidth={2}
              dot={false}
            />
          </LineChart>
        </ChartContainer>
      </WidgetContent>
    </Widget>
  );
}

/* ----------------------------------------------------------------------------
 * With bar chart: requests over time
 * ------------------------------------------------------------------------- */

const REQUEST_COUNTS = [
  680, 1150, 1470, 1130, 560, 470, 960, 1200, 1120, 1060, 780, 930, 950, 1050,
  1740, 940, 1570, 1250, 930, 1280, 1180, 1320, 950, 980, 680, 510, 960, 860,
  630, 380,
];

const REQUESTS = SEPTEMBER.map((date, i) => ({
  date,
  requests: REQUEST_COUNTS[i] ?? 0,
}));

const requestsConfig = {
  requests: { label: "Requests", color: SERIES.base },
} satisfies ChartConfig;

function WithBarChartStory() {
  return (
    <Widget className="w-full max-w-[520px]">
      <WidgetHeader>
        <WidgetTitle>Requests Over Time</WidgetTitle>
        <WidgetLegend>
          <WidgetLegendItem color={requestsConfig.requests.color}>
            Requests
          </WidgetLegendItem>
        </WidgetLegend>
      </WidgetHeader>
      <WidgetContent>
        <ChartContainer
          config={requestsConfig}
          className="aspect-auto h-[220px] w-full"
        >
          <BarChart data={REQUESTS} margin={{ top: 8, right: 8, left: 0 }}>
            <CartesianGrid vertical={false} />
            <XAxis dataKey="date" ticks={SEPTEMBER_TICKS} {...axisProps} />
            <YAxis
              width={40}
              domain={[0, 1800]}
              ticks={[0, 450, 900, 1350, 1800]}
              {...axisProps}
            />
            <ChartTooltip content={<ChartTooltipContent />} />
            <Bar
              dataKey="requests"
              fill="var(--color-requests)"
              radius={[2, 2, 0, 0]}
            />
          </BarChart>
        </ChartContainer>
      </WidgetContent>
    </Widget>
  );
}

/* ----------------------------------------------------------------------------
 * With pie chart: browser usage
 * ------------------------------------------------------------------------- */

const BROWSERS = [
  { browser: "chrome", share: 62, fill: "var(--color-chrome)" },
  { browser: "safari", share: 19, fill: "var(--color-safari)" },
  { browser: "firefox", share: 10, fill: "var(--color-firefox)" },
  { browser: "edge", share: 9, fill: "var(--color-edge)" },
] as const;

const browsersConfig = {
  share: { label: "Share" },
  chrome: { label: "Chrome", color: SERIES.light },
  safari: { label: "Safari", color: SERIES.base },
  firefox: { label: "Firefox", color: SERIES.dark },
  edge: { label: "Edge", color: SERIES.darkest },
} satisfies ChartConfig;

function WithPieChartStory() {
  return (
    <Widget className="w-full max-w-[360px]">
      <WidgetHeader>
        <WidgetTitle>Browser Usage</WidgetTitle>
      </WidgetHeader>
      <WidgetContent className="flex flex-col items-center gap-4">
        <ChartContainer
          config={browsersConfig}
          className="aspect-auto h-[200px] w-full"
        >
          <PieChart>
            <ChartTooltip
              content={<ChartTooltipContent nameKey="browser" hideLabel />}
            />
            <Pie
              data={BROWSERS}
              dataKey="share"
              nameKey="browser"
              outerRadius={80}
            >
              {BROWSERS.map((entry) => (
                <Cell key={entry.browser} fill={entry.fill} />
              ))}
            </Pie>
          </PieChart>
        </ChartContainer>
        <WidgetLegend className="flex-wrap justify-center">
          {BROWSERS.map((entry) => (
            <WidgetLegendItem
              key={entry.browser}
              color={browsersConfig[entry.browser].color}
            >
              {browsersConfig[entry.browser].label}
            </WidgetLegendItem>
          ))}
        </WidgetLegend>
      </WidgetContent>
    </Widget>
  );
}

/* ----------------------------------------------------------------------------
 * With table: team members
 * ------------------------------------------------------------------------- */

const MEMBERS = [
  {
    name: "Kate Moore",
    role: "Owner",
    status: "Active",
    email: "kate@acme.ai",
  },
  {
    name: "John Smith",
    role: "Admin",
    status: "Active",
    email: "john@acme.ai",
  },
  {
    name: "Sara Johnson",
    role: "Developer",
    status: "On Leave",
    email: "sara@acme.ai",
  },
  {
    name: "Michael Brown",
    role: "Billing",
    status: "Active",
    email: "michael@acme.ai",
  },
];

function WithTableHeaderStory() {
  return (
    <Widget className="w-full max-w-[640px]">
      <WidgetHeader>
        <WidgetTitle>Team Members</WidgetTitle>
        <WidgetDescription>{MEMBERS.length} members</WidgetDescription>
      </WidgetHeader>
      <Table variant="widget" aria-label="Team members">
        <TableHeader>
          <TableRow>
            <TableHead>Name</TableHead>
            <TableHead>Role</TableHead>
            <TableHead>Status</TableHead>
            <TableHead>Email</TableHead>
          </TableRow>
        </TableHeader>
        <TableBody>
          {MEMBERS.map((member) => (
            <TableRow key={member.email}>
              <TableCell>{member.name}</TableCell>
              <TableCell>{member.role}</TableCell>
              <TableCell>{member.status}</TableCell>
              <TableCell>{member.email}</TableCell>
            </TableRow>
          ))}
        </TableBody>
      </Table>
    </Widget>
  );
}

function WithTableStory() {
  return (
    <Widget className="w-full max-w-[640px]">
      <WidgetHeader>
        <WidgetTitle>Team Members</WidgetTitle>
        <WidgetDescription>{MEMBERS.length} members</WidgetDescription>
      </WidgetHeader>
      <WidgetContent className="p-0">
        <Table variant="secondary" aria-label="Team members">
          <TableHeader className="sr-only">
            <TableRow>
              <TableHead>Name</TableHead>
              <TableHead>Role</TableHead>
              <TableHead>Status</TableHead>
              <TableHead>Email</TableHead>
            </TableRow>
          </TableHeader>
          <TableBody>
            {MEMBERS.map((member) => (
              <TableRow key={member.email} className="last:[&>td]:border-b-0">
                <TableCell>{member.name}</TableCell>
                <TableCell>{member.role}</TableCell>
                <TableCell>{member.status}</TableCell>
                <TableCell>{member.email}</TableCell>
              </TableRow>
            ))}
          </TableBody>
        </Table>
      </WidgetContent>
    </Widget>
  );
}

/* ----------------------------------------------------------------------------
 * Usage summary: a table with progress circles
 * ------------------------------------------------------------------------- */

// HeroUI ProgressCircle `sm`: a 20px ring, 4/36 stroke, round cap, from 12
// o'clock. Plain markup: we don't have the component.
function ProgressCircle({
  value,
  label,
  tone = "primary",
}: {
  value: number;
  label: string;
  tone?: "primary" | "default";
}) {
  const circumference = 2 * Math.PI * 16;
  return (
    <svg
      role="progressbar"
      aria-label={label}
      aria-valuenow={value}
      aria-valuemin={0}
      aria-valuemax={100}
      viewBox="0 0 36 36"
      className="size-5 shrink-0 fill-none"
    >
      <circle
        cx="18"
        cy="18"
        r="16"
        strokeWidth="4"
        className="stroke-default"
      />
      <circle
        cx="18"
        cy="18"
        r="16"
        strokeWidth="4"
        strokeLinecap="round"
        strokeDasharray={circumference}
        strokeDashoffset={circumference * (1 - value / 100)}
        transform="rotate(-90 18 18)"
        className={
          tone === "primary" ? "stroke-primary" : "stroke-default-foreground"
        }
      />
    </svg>
  );
}

const USAGE = [
  { type: "Total API Requests", amount: "33.1K", usage: 33, tone: "default" },
  { type: "Input Tokens", amount: "98.2M", usage: 62, tone: "primary" },
  { type: "Output Tokens", amount: "59M", usage: 37, tone: "primary" },
  { type: "Total Spend", amount: "$149.61", usage: 75, tone: "primary" },
] as const;

function UsageSummaryStory() {
  return (
    <Widget className="w-full max-w-[520px]">
      <div
        aria-hidden
        className="grid grid-cols-[5fr_2fr] items-center px-5 py-2 text-xs font-medium text-muted-foreground"
      >
        <span>Usage Type</span>
        <span>Amount</span>
      </div>
      <WidgetContent className="flex flex-col p-0">
        <Table variant="secondary" aria-label="Usage summary">
          <TableHeader className="sr-only">
            <TableRow>
              <TableHead>Usage Type</TableHead>
              <TableHead>Amount</TableHead>
            </TableRow>
          </TableHeader>
          <TableBody>
            {USAGE.map((row) => (
              <TableRow key={row.type} className="last:[&>td]:border-b-0">
                <TableCell className="w-[70%]">
                  <div className="flex items-center gap-3">
                    <ProgressCircle
                      value={row.usage}
                      label={`${row.type} usage`}
                      tone={row.tone}
                    />
                    <span className="font-medium">{row.type}</span>
                  </div>
                </TableCell>
                <TableCell className="font-semibold tabular-nums">
                  {row.amount}
                </TableCell>
              </TableRow>
            ))}
          </TableBody>
        </Table>
      </WidgetContent>
    </Widget>
  );
}

/* ----------------------------------------------------------------------------
 * Dashboard grid (fullscreen)
 * ------------------------------------------------------------------------- */

const OVERVIEW = [
  { label: "Revenue", value: "$228K", change: "12.5%", trend: "up" },
  { label: "Subscriptions", value: "1,234", change: "8.2%", trend: "up" },
  { label: "Active users", value: "8,921", change: "3.1%", trend: "up" },
  { label: "Conversion", value: "3.2%", change: "0.4%", trend: "down" },
] as const;

const REVENUE = MONTHS.map((month, i) => ({
  month,
  revenue:
    [4200, 5800, 4900, 7200, 6100, 8400, 7800, 9200, 8600, 10200, 9800, 11500][
      i
    ] ?? 0,
}));

const revenueConfig = {
  revenue: { label: "Revenue", color: SERIES.base },
} satisfies ChartConfig;

const VISITS = MONTHS.slice(0, 6).map((month, i) => ({
  month,
  organic: [1970, 5000, 8030, 6970, 9510, 8030][i] ?? 0,
  paid: [990, 3030, 5000, 5990, 4010, 5490][i] ?? 0,
}));

const visitsConfig = {
  organic: { label: "Organic", color: SERIES.base },
  paid: { label: "Paid", color: SERIES.darkest },
} satisfies ChartConfig;

const SIGNUPS = MONTHS.map((month, i) => ({
  month,
  signups: [18, 32, 28, 45, 38, 52, 42, 55, 48, 60, 53, 58][i] ?? 0,
}));

const signupsConfig = {
  signups: { label: "Signups", color: SERIES.base },
} satisfies ChartConfig;

function DashboardGridStory() {
  const revenueGradient = `revenue-${useId().replace(/:/g, "")}`;
  return (
    <div className="flex min-h-dvh items-center justify-center bg-background p-4 sm:p-10">
      <div className="grid w-full max-w-[960px] grid-cols-1 gap-3 sm:grid-cols-2">
        <Widget className="sm:col-span-2">
          <WidgetHeader>
            <WidgetTitle>Overview</WidgetTitle>
          </WidgetHeader>
          <WidgetContent className="grid grid-cols-2 gap-4 sm:grid-cols-4">
            {OVERVIEW.map((stat) => (
              <div key={stat.label} className="flex flex-col gap-1">
                <span className="text-xs text-muted-foreground">
                  {stat.label}
                </span>
                <div className="flex flex-wrap items-center gap-2">
                  <span className="text-xl font-semibold text-foreground tabular-nums">
                    {stat.value}
                  </span>
                  <TrendChip value={stat.change} trend={stat.trend} soft />
                </div>
              </div>
            ))}
          </WidgetContent>
        </Widget>

        <Widget>
          <WidgetHeader>
            <WidgetTitle>Revenue</WidgetTitle>
            <TrendChip value="12.5%" trend="up" />
          </WidgetHeader>
          <WidgetContent>
            <ChartContainer
              config={revenueConfig}
              className="aspect-auto h-[180px] w-full"
            >
              <AreaChart data={REVENUE} margin={{ top: 8, right: 8, left: 0 }}>
                <defs>
                  <linearGradient
                    id={revenueGradient}
                    x1="0"
                    y1="0"
                    x2="0"
                    y2="1"
                  >
                    <stop
                      offset="0%"
                      stopColor="var(--color-revenue)"
                      stopOpacity={0.15}
                    />
                    <stop
                      offset="100%"
                      stopColor="var(--color-revenue)"
                      stopOpacity={0}
                    />
                  </linearGradient>
                </defs>
                <CartesianGrid vertical={false} />
                <XAxis dataKey="month" {...axisProps} />
                <YAxis
                  width={40}
                  domain={[0, 12000]}
                  ticks={[0, 3000, 6000, 9000, 12000]}
                  tickFormatter={(value: number) => `$${value / 1000}k`}
                  {...axisProps}
                />
                <ChartTooltip
                  content={<ChartTooltipContent indicator="dot" />}
                />
                <Area
                  dataKey="revenue"
                  type="monotone"
                  stroke="var(--color-revenue)"
                  strokeWidth={2}
                  fill={`url(#${revenueGradient})`}
                />
              </AreaChart>
            </ChartContainer>
          </WidgetContent>
        </Widget>

        <Widget>
          <WidgetHeader>
            <WidgetTitle>Traffic</WidgetTitle>
            <WidgetLegend>
              <WidgetLegendItem color={visitsConfig.organic.color}>
                Organic
              </WidgetLegendItem>
              <WidgetLegendItem color={visitsConfig.paid.color}>
                Paid
              </WidgetLegendItem>
            </WidgetLegend>
          </WidgetHeader>
          <WidgetContent>
            <ChartContainer
              config={visitsConfig}
              className="aspect-auto h-[180px] w-full"
            >
              <LineChart data={VISITS} margin={{ top: 8, right: 8, left: 0 }}>
                <CartesianGrid vertical={false} />
                <XAxis dataKey="month" {...axisProps} />
                <YAxis
                  width={36}
                  domain={[0, 10000]}
                  ticks={[0, 2500, 5000, 7500, 10000]}
                  tickFormatter={compact}
                  {...axisProps}
                />
                <ChartTooltip
                  content={<ChartTooltipContent indicator="dot" />}
                />
                <Line
                  dataKey="organic"
                  type="monotone"
                  stroke="var(--color-organic)"
                  strokeWidth={2}
                  dot={false}
                />
                <Line
                  dataKey="paid"
                  type="monotone"
                  stroke="var(--color-paid)"
                  strokeWidth={2}
                  dot={false}
                />
              </LineChart>
            </ChartContainer>
          </WidgetContent>
        </Widget>

        <Widget className="sm:col-span-2">
          <WidgetHeader>
            <WidgetTitle className="shrink-0">Monthly Signups</WidgetTitle>
            <WidgetDescription className="text-end">
              New workspaces — Jan to Dec 2025
            </WidgetDescription>
          </WidgetHeader>
          <WidgetContent>
            <ChartContainer
              config={signupsConfig}
              className="aspect-auto h-[180px] w-full"
            >
              <BarChart data={SIGNUPS} margin={{ top: 8, right: 8, left: 0 }}>
                <CartesianGrid vertical={false} />
                <XAxis dataKey="month" {...axisProps} />
                <YAxis
                  width={30}
                  domain={[0, 60]}
                  ticks={[0, 15, 30, 45, 60]}
                  {...axisProps}
                />
                <ChartTooltip content={<ChartTooltipContent />} />
                <Bar
                  dataKey="signups"
                  fill="var(--color-signups)"
                  radius={10}
                  maxBarSize={20}
                />
              </BarChart>
            </ChartContainer>
          </WidgetContent>
        </Widget>
      </div>
    </div>
  );
}

export const stories: StoryFile = {
  description:
    "A dashboard container: a surface-secondary shell with a header (title, description or legend) around an elevated white content area for charts, tables or KPIs.",
  stories: [
    { name: "Usage", render: UsageStory },
    {
      name: "Dashboard grid",
      description:
        "Widgets compose into a responsive dashboard: one column on mobile, two from `sm`.",
      layout: "fullscreen",
      render: DashboardGridStory,
    },
    {
      name: "With KPIs",
      description:
        "KPI tiles with trend chips and sparklines, divided by separators.",
      render: WithKpisStory,
    },
    { name: "With line chart", render: WithLineChartStory },
    { name: "With bar chart", render: WithBarChartStory },
    { name: "With pie chart", render: WithPieChartStory },
    {
      name: "With table",
      description:
        "A `secondary` table with its header visually hidden; `p-0` on the content lets rows run edge to edge.",
      render: WithTableStory,
    },
    { name: "With table header", render: WithTableHeaderStory },
    {
      name: "Usage summary",
      description:
        "Column labels on the shell above a table with progress circles: structured data, no chart.",
      render: UsageSummaryStory,
    },
  ],
};
