"use client";

import type { Popover as PopoverPrimitive } from "@base-ui/react/popover";
import { cn } from "cn";
import { ChartNoAxesColumnIcon } from "lucide-react";
import { useLocale, useTranslations } from "next-intl";
import { type ComponentProps, createContext, type ReactNode, use } from "react";
import { ChatMessageAction } from "@/components/ui/chat-message-actions";
import {
  Popover,
  PopoverContent,
  PopoverTrigger,
} from "@/components/ui/popover";
import { intlLocale, type Locale } from "@/i18n/config";
import { formatCredits } from "@/lib/credits/format";

// Message usage: a quiet footer action that opens a popover with the turn's
// numbers. It sits beside the copy and regenerate actions as a 32px ghost
// icon button (ChatMessageAction, so it dims with the footer); from `md` it
// widens into an inline summary, "1.2K tokens · $0.0042", in 12px tabular
// figures. The popover is our 24px overlay (motion-popup) laid out as a
// header (model, and the requested model when another one answered) over
// groups of label / value rows: 12px muted labels, right-aligned tabular
// values, a 1px separator between groups, and the total in medium weight.
// Rows without data are left out; zeros stay, dimmed. Unknown cost reads
// "Price unavailable" and drops out of the summary. Credits (what the user
// was charged, `creditMicros`) sit under the cost in the same group.
//
// Composition:
//   <MessageUsage usage={usage}>
//     <MessageUsageTrigger />
//     <MessageUsageContent />
//   </MessageUsage>
//
// The formatters (`formatTokenCount`, `formatCompactTokenCount`, `formatCost`,
// `formatDuration`) are exported for the other usage surfaces (context meter,
// run inspector), and bundled for the page's locale by `useUsageFormat`. They
// format in the page's locale (`intlLocale`), never the browser's: the server
// and the browser must print the same string, or hydration fails.

interface MessageUsageData {
  /** The model that answered. */
  model?: string;
  /** The model the user picked, when a different one answered. */
  requestedModel?: string;
  /** Input tokens billed at the full rate (not read from or written to the cache). */
  inputTokens?: number;
  cacheReadTokens?: number;
  cacheWriteTokens?: number;
  outputTokens?: number;
  /** Reasoning tokens. Shown as part of the output. */
  reasoningTokens?: number;
  /** Defaults to input + cache read + cache write + output. */
  totalTokens?: number;
  /** Cost in `currency`. `null` means the price is unknown. */
  cost?: number | null;
  /** ISO 4217 code. Defaults to USD. */
  currency?: string;
  /** Credits charged to the user, in micro-credits. */
  creditMicros?: number;
  /** Wall time of the whole turn, in milliseconds. */
  durationMs?: number;
  /** Time to the first streamed token, in milliseconds. */
  timeToFirstTokenMs?: number;
  /** Model requests the turn made (tool loops make several). */
  modelCalls?: number;
  toolCalls?: number;
}

/** Units and the summary line, from `usage.format`. */
type UsageFormatTranslator = ReturnType<typeof useTranslations<"usage.format">>;

interface NumberFormats {
  integer: Intl.NumberFormat;
  /** Whole numbers without grouping, for durations ("1000ms"). */
  plain: Intl.NumberFormat;
  compact: Intl.NumberFormat;
  tenths: Intl.NumberFormat;
  twoDigits: Intl.NumberFormat;
}

const numberFormats = new Map<Locale, NumberFormats>();

function numberFormatsFor(locale: Locale): NumberFormats {
  let formats = numberFormats.get(locale);
  if (!formats) {
    const tag = intlLocale(locale);
    formats = {
      integer: new Intl.NumberFormat(tag, { maximumFractionDigits: 0 }),
      plain: new Intl.NumberFormat(tag, {
        maximumFractionDigits: 0,
        useGrouping: false,
      }),
      compact: new Intl.NumberFormat(tag, {
        notation: "compact",
        maximumFractionDigits: 1,
      }),
      tenths: new Intl.NumberFormat(tag, {
        minimumFractionDigits: 1,
        maximumFractionDigits: 1,
        useGrouping: false,
      }),
      twoDigits: new Intl.NumberFormat(tag, {
        minimumIntegerDigits: 2,
        useGrouping: false,
      }),
    };
    numberFormats.set(locale, formats);
  }
  return formats;
}

/** 1234567 → "1,234,567". */
function formatTokenCount(value: number, locale: Locale) {
  return numberFormatsFor(locale).integer.format(value);
}

/** 1234 → "1.2K", 1234567 → "1.2M", 999 → "999". */
function formatCompactTokenCount(value: number, locale: Locale) {
  return numberFormatsFor(locale).compact.format(value);
}

/**
 * Under a dollar, two significant digits ("$0.0042", "$0.014", "$0.24");
 * from a dollar, cents ("$1.24"); anything under a hundredth of a cent reads
 * "<$0.0001". `null`/`undefined` returns `undefined`.
 */
function formatCost(
  cost: number | null | undefined,
  locale: Locale,
  currency = "USD",
) {
  if (cost === null || cost === undefined || !Number.isFinite(cost)) {
    return undefined;
  }
  const tag = intlLocale(locale);
  if (cost === 0) {
    return new Intl.NumberFormat(tag, {
      style: "currency",
      currency,
    }).format(0);
  }
  if (cost > 0 && cost < 0.0001) {
    return `<${new Intl.NumberFormat(tag, {
      style: "currency",
      currency,
      maximumFractionDigits: 4,
    }).format(0.0001)}`;
  }
  if (cost < 1) {
    // Two significant digits, at least cents: $0.0042, $0.014, $0.24, $0.50.
    const digits = Math.max(2, 1 - Math.floor(Math.log10(cost)));
    return new Intl.NumberFormat(tag, {
      style: "currency",
      currency,
      minimumFractionDigits: 2,
      maximumFractionDigits: Math.min(digits, 6),
    }).format(cost);
  }
  return new Intl.NumberFormat(tag, {
    style: "currency",
    currency,
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  }).format(cost);
}

/** 840 → "840ms", 4210 → "4.2s", 42000 → "42s", 125000 → "2m 05s", 3720000 → "1h 02m". */
function formatDuration(ms: number, locale: Locale, t: UsageFormatTranslator) {
  if (!Number.isFinite(ms) || ms < 0) return "—";
  const formats = numberFormatsFor(locale);
  if (ms < 1000) {
    return t("milliseconds", { value: formats.plain.format(Math.round(ms)) });
  }
  const seconds = ms / 1000;
  if (seconds < 10) {
    return t("seconds", {
      value: formats.tenths.format(Math.floor(seconds * 10) / 10),
    });
  }
  if (seconds < 60) {
    return t("seconds", { value: formats.plain.format(Math.floor(seconds)) });
  }
  const totalSeconds = Math.floor(seconds);
  const hours = Math.floor(totalSeconds / 3600);
  const minutes = Math.floor((totalSeconds % 3600) / 60);
  const rest = totalSeconds % 60;
  if (hours > 0) {
    return t("hoursMinutes", {
      hours: formats.plain.format(hours),
      minutes: formats.twoDigits.format(minutes),
    });
  }
  return t("minutesSeconds", {
    minutes: formats.plain.format(minutes),
    seconds: formats.twoDigits.format(rest),
  });
}

function totalTokensOf(usage: MessageUsageData) {
  if (usage.totalTokens !== undefined) return usage.totalTokens;
  const parts = [
    usage.inputTokens,
    usage.cacheReadTokens,
    usage.cacheWriteTokens,
    usage.outputTokens,
  ].filter((value): value is number => value !== undefined);
  return parts.length > 0 ? parts.reduce((sum, value) => sum + value, 0) : 0;
}

function hasTokens(usage: MessageUsageData) {
  return (
    usage.totalTokens !== undefined ||
    usage.inputTokens !== undefined ||
    usage.cacheReadTokens !== undefined ||
    usage.cacheWriteTokens !== undefined ||
    usage.outputTokens !== undefined
  );
}

/** The compact inline form: "1.2K tokens · $0.0042". */
function formatUsageSummary(
  usage: MessageUsageData,
  locale: Locale,
  t: UsageFormatTranslator,
) {
  const parts: string[] = [];
  if (hasTokens(usage)) {
    const total = totalTokensOf(usage);
    parts.push(
      t("tokens", {
        count: total,
        total: formatCompactTokenCount(total, locale),
      }),
    );
  }
  const cost = formatCost(usage.cost, locale, usage.currency);
  if (cost) parts.push(cost);
  return parts.join(" · ");
}

/**
 * The formatters above for the page's locale: what every usage surface
 * (this footer, the context meter, the run inspector) calls.
 */
function useUsageFormat() {
  const locale = useLocale();
  const t = useTranslations("usage.format");
  return {
    tokenCount: (value: number) => formatTokenCount(value, locale),
    compactTokenCount: (value: number) =>
      formatCompactTokenCount(value, locale),
    cost: (cost: number | null | undefined, currency?: string) =>
      formatCost(cost, locale, currency),
    duration: (ms: number) => formatDuration(ms, locale, t),
    summary: (usage: MessageUsageData) => formatUsageSummary(usage, locale, t),
    credits: (micros: number) => formatCredits(micros, locale),
  };
}

const MessageUsageContext = createContext<MessageUsageData>({});

// The root: holds the usage and the popover's open state (`open`,
// `defaultOpen`, `onOpenChange`).
function MessageUsage({
  usage,
  ...props
}: PopoverPrimitive.Root.Props & {
  /** The turn's numbers. Leave a field undefined to hide its row. */
  usage: MessageUsageData;
}) {
  return (
    <MessageUsageContext value={usage}>
      <Popover {...props} />
    </MessageUsageContext>
  );
}

// The footer action. `summary` controls the inline text: "auto" shows it from
// `md`, "always" and "never" do what they say. Children replace the content.
function MessageUsageTrigger({
  summary = "auto",
  tooltip,
  className,
  children,
  ...props
}: ComponentProps<typeof ChatMessageAction> & {
  summary?: "auto" | "always" | "never";
}) {
  const usage = use(MessageUsageContext);
  const t = useTranslations("usage.message");
  const format = useUsageFormat();
  const text = format.summary(usage);

  return (
    <ChatMessageAction
      data-slot="message-usage-trigger"
      data-summary={summary}
      aria-label={text ? t("ariaLabel", { summary: text }) : t("label")}
      tooltip={tooltip ?? t("label")}
      render={<PopoverTrigger />}
      className={cn(
        "gap-1.5 text-xs font-normal tabular-nums",
        summary === "auto" && "md:w-auto! md:px-2",
        summary === "always" && "w-auto! px-2",
        className,
      )}
      {...props}
    >
      {children ?? (
        <>
          <ChartNoAxesColumnIcon aria-hidden="true" />
          {text && summary !== "never" ? (
            <span
              data-slot="message-usage-summary"
              className={cn(summary === "auto" && "hidden md:inline")}
            >
              {text}
            </span>
          ) : null}
        </>
      )}
    </ChatMessageAction>
  );
}

// The compact text on its own, for a custom trigger or a list row.
function MessageUsageSummary({ className, ...props }: ComponentProps<"span">) {
  const usage = use(MessageUsageContext);
  const format = useUsageFormat();
  return (
    <span
      data-slot="message-usage-summary"
      className={cn("tabular-nums", className)}
      {...props}
    >
      {format.summary(usage)}
    </span>
  );
}

// The popover. Without children it renders MessageUsageDetails.
function MessageUsageContent({
  className,
  children,
  side = "top",
  align = "start",
  ...props
}: ComponentProps<typeof PopoverContent>) {
  return (
    <PopoverContent
      data-slot="message-usage-content"
      side={side}
      align={align}
      className={cn("w-72 max-w-[calc(100vw-1rem)] gap-0 p-0", className)}
      {...props}
    >
      {children ?? <MessageUsageDetails />}
    </PopoverContent>
  );
}

// A group of rows, with a 1px separator above every group but the first.
function MessageUsageGroup({ className, ...props }: ComponentProps<"dl">) {
  return (
    <dl
      data-slot="message-usage-group"
      className={cn(
        "grid grid-cols-[minmax(0,1fr)_auto] gap-x-4 gap-y-1.5 border-t border-separator px-4 py-3 text-xs first:border-t-0",
        className,
      )}
      {...props}
    />
  );
}

// One label / value row. `inset` indents a row that is part of the one above
// (reasoning inside output); `emphasis` sets the total in medium weight.
function MessageUsageRow({
  label,
  value,
  inset = false,
  emphasis = false,
  muted = false,
  className,
}: {
  label: ReactNode;
  value: ReactNode;
  inset?: boolean;
  emphasis?: boolean;
  /** Dims the value (zeros, "Price unavailable"). */
  muted?: boolean;
  className?: string;
}) {
  return (
    <div data-slot="message-usage-row" className={cn("contents", className)}>
      <dt
        className={cn(
          "min-w-0 truncate text-muted-foreground",
          inset && "ps-3",
          emphasis && "font-medium text-foreground",
        )}
      >
        {label}
      </dt>
      <dd
        className={cn(
          "text-end text-foreground tabular-nums",
          emphasis && "font-medium",
          muted && "text-muted-foreground",
        )}
      >
        {value}
      </dd>
    </div>
  );
}

function tokenRow(
  label: string,
  value: number | undefined,
  locale: Locale,
  options: { inset?: boolean; emphasis?: boolean } = {},
) {
  if (value === undefined) return null;
  return (
    <MessageUsageRow
      key={label}
      label={label}
      value={formatTokenCount(value, locale)}
      muted={value === 0}
      {...options}
    />
  );
}

// The default popover body: the model header and every known number.
function MessageUsageDetails({ className, ...props }: ComponentProps<"div">) {
  const usage = use(MessageUsageContext);
  const locale = useLocale();
  const t = useTranslations("usage.message");
  const format = useUsageFormat();
  const fellBack =
    usage.requestedModel !== undefined &&
    usage.model !== undefined &&
    usage.requestedModel !== usage.model;
  const cost = format.cost(usage.cost, usage.currency);
  const hasTiming =
    usage.durationMs !== undefined || usage.timeToFirstTokenMs !== undefined;
  const hasCalls =
    usage.modelCalls !== undefined || usage.toolCalls !== undefined;

  return (
    <div
      data-slot="message-usage-details"
      className={cn("flex flex-col", className)}
      {...props}
    >
      {usage.model ? (
        <div
          data-slot="message-usage-header"
          className="flex flex-col gap-0.5 border-b border-separator px-4 pt-3.5 pb-3"
        >
          <span className="text-[11px] font-medium text-muted-foreground">
            {fellBack ? t("answeredBy") : t("model")}
          </span>
          <span className="text-sm font-medium wrap-anywhere text-foreground">
            {usage.model}
          </span>
          {fellBack ? (
            <span className="text-xs wrap-anywhere text-muted-foreground">
              {t("youPicked", { model: usage.requestedModel ?? "" })}
            </span>
          ) : null}
        </div>
      ) : null}
      {hasTokens(usage) ? (
        <MessageUsageGroup aria-label={t("tokens")}>
          {tokenRow(t("input"), usage.inputTokens, locale)}
          {tokenRow(t("cacheRead"), usage.cacheReadTokens, locale)}
          {tokenRow(t("cacheWrite"), usage.cacheWriteTokens, locale)}
          {tokenRow(t("output"), usage.outputTokens, locale)}
          {tokenRow(t("reasoning"), usage.reasoningTokens, locale, {
            inset: true,
          })}
          {tokenRow(t("total"), totalTokensOf(usage), locale, {
            emphasis: true,
          })}
        </MessageUsageGroup>
      ) : null}
      {usage.cost !== undefined || usage.creditMicros !== undefined ? (
        <MessageUsageGroup aria-label={t("cost")}>
          {usage.cost !== undefined ? (
            <MessageUsageRow
              label={t("cost")}
              value={cost ?? t("priceUnavailable")}
              muted={cost === undefined || usage.cost === 0}
              emphasis={cost !== undefined}
            />
          ) : null}
          {usage.creditMicros !== undefined ? (
            <MessageUsageRow
              label={t("creditsCharged")}
              value={format.credits(usage.creditMicros)}
              muted={usage.creditMicros === 0}
            />
          ) : null}
        </MessageUsageGroup>
      ) : null}
      {hasTiming ? (
        <MessageUsageGroup aria-label={t("timing")}>
          {usage.durationMs !== undefined ? (
            <MessageUsageRow
              label={t("duration")}
              value={format.duration(usage.durationMs)}
            />
          ) : null}
          {usage.timeToFirstTokenMs !== undefined ? (
            <MessageUsageRow
              label={t("timeToFirstToken")}
              value={format.duration(usage.timeToFirstTokenMs)}
            />
          ) : null}
        </MessageUsageGroup>
      ) : null}
      {hasCalls ? (
        <MessageUsageGroup aria-label={t("calls")}>
          {usage.modelCalls !== undefined ? (
            <MessageUsageRow
              label={t("modelCalls")}
              value={format.tokenCount(usage.modelCalls)}
              muted={usage.modelCalls === 0}
            />
          ) : null}
          {usage.toolCalls !== undefined ? (
            <MessageUsageRow
              label={t("toolCalls")}
              value={format.tokenCount(usage.toolCalls)}
              muted={usage.toolCalls === 0}
            />
          ) : null}
        </MessageUsageGroup>
      ) : null}
    </div>
  );
}

export {
  formatCompactTokenCount,
  formatCost,
  formatDuration,
  formatTokenCount,
  formatUsageSummary,
  MessageUsage,
  MessageUsageContent,
  type MessageUsageData,
  MessageUsageDetails,
  MessageUsageGroup,
  MessageUsageRow,
  MessageUsageSummary,
  MessageUsageTrigger,
  type UsageFormatTranslator,
  useUsageFormat,
};
