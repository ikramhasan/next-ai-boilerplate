"use client";

import type { Popover as PopoverPrimitive } from "@base-ui/react/popover";
import { cn } from "cn";
import { ChartNoAxesColumnIcon } from "lucide-react";
import { type ComponentProps, createContext, type ReactNode, use } from "react";
import { ChatMessageAction } from "@/components/ui/chat-message-actions";
import {
  Popover,
  PopoverContent,
  PopoverTrigger,
} from "@/components/ui/popover";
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
// run inspector). They format in en-US on purpose: the server and the browser
// must print the same string, or hydration fails.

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

const LOCALE = "en-US";

const integerFormat = new Intl.NumberFormat(LOCALE, {
  maximumFractionDigits: 0,
});
const compactFormat = new Intl.NumberFormat(LOCALE, {
  notation: "compact",
  maximumFractionDigits: 1,
});

/** 1234567 → "1,234,567". */
function formatTokenCount(value: number) {
  return integerFormat.format(value);
}

/** 1234 → "1.2K", 1234567 → "1.2M", 999 → "999". */
function formatCompactTokenCount(value: number) {
  return compactFormat.format(value);
}

/**
 * Under a dollar, two significant digits ("$0.0042", "$0.014", "$0.24");
 * from a dollar, cents ("$1.24"); anything under a hundredth of a cent reads
 * "<$0.0001". `null`/`undefined` returns `undefined`.
 */
function formatCost(cost: number | null | undefined, currency = "USD") {
  if (cost === null || cost === undefined || !Number.isFinite(cost)) {
    return undefined;
  }
  if (cost === 0) {
    return new Intl.NumberFormat(LOCALE, {
      style: "currency",
      currency,
    }).format(0);
  }
  if (cost > 0 && cost < 0.0001) {
    return `<${new Intl.NumberFormat(LOCALE, {
      style: "currency",
      currency,
      maximumFractionDigits: 4,
    }).format(0.0001)}`;
  }
  if (cost < 1) {
    // Two significant digits, at least cents: $0.0042, $0.014, $0.24, $0.50.
    const digits = Math.max(2, 1 - Math.floor(Math.log10(cost)));
    return new Intl.NumberFormat(LOCALE, {
      style: "currency",
      currency,
      minimumFractionDigits: 2,
      maximumFractionDigits: Math.min(digits, 6),
    }).format(cost);
  }
  return new Intl.NumberFormat(LOCALE, {
    style: "currency",
    currency,
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  }).format(cost);
}

/** 840 → "840ms", 4210 → "4.2s", 42000 → "42s", 125000 → "2m 05s", 3720000 → "1h 02m". */
function formatDuration(ms: number) {
  if (!Number.isFinite(ms) || ms < 0) return "—";
  if (ms < 1000) return `${Math.round(ms)}ms`;
  const seconds = ms / 1000;
  if (seconds < 10) return `${(Math.floor(seconds * 10) / 10).toFixed(1)}s`;
  if (seconds < 60) return `${Math.floor(seconds)}s`;
  const totalSeconds = Math.floor(seconds);
  const hours = Math.floor(totalSeconds / 3600);
  const minutes = Math.floor((totalSeconds % 3600) / 60);
  const rest = totalSeconds % 60;
  if (hours > 0) return `${hours}h ${String(minutes).padStart(2, "0")}m`;
  return `${minutes}m ${String(rest).padStart(2, "0")}s`;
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
function formatUsageSummary(usage: MessageUsageData) {
  const parts: string[] = [];
  if (hasTokens(usage)) {
    const total = totalTokensOf(usage);
    parts.push(
      `${formatCompactTokenCount(total)} ${total === 1 ? "token" : "tokens"}`,
    );
  }
  const cost = formatCost(usage.cost, usage.currency);
  if (cost) parts.push(cost);
  return parts.join(" · ");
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
  tooltip = "Usage",
  className,
  children,
  ...props
}: ComponentProps<typeof ChatMessageAction> & {
  summary?: "auto" | "always" | "never";
}) {
  const usage = use(MessageUsageContext);
  const text = formatUsageSummary(usage);

  return (
    <ChatMessageAction
      data-slot="message-usage-trigger"
      data-summary={summary}
      aria-label={text ? `Usage: ${text}` : "Usage"}
      tooltip={tooltip}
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
  return (
    <span
      data-slot="message-usage-summary"
      className={cn("tabular-nums", className)}
      {...props}
    >
      {formatUsageSummary(usage)}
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
  options: { inset?: boolean; emphasis?: boolean } = {},
) {
  if (value === undefined) return null;
  return (
    <MessageUsageRow
      key={label}
      label={label}
      value={formatTokenCount(value)}
      muted={value === 0}
      {...options}
    />
  );
}

// The default popover body: the model header and every known number.
function MessageUsageDetails({ className, ...props }: ComponentProps<"div">) {
  const usage = use(MessageUsageContext);
  const fellBack =
    usage.requestedModel !== undefined &&
    usage.model !== undefined &&
    usage.requestedModel !== usage.model;
  const cost = formatCost(usage.cost, usage.currency);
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
            {fellBack ? "Answered by" : "Model"}
          </span>
          <span className="text-sm font-medium wrap-anywhere text-foreground">
            {usage.model}
          </span>
          {fellBack ? (
            <span className="text-xs wrap-anywhere text-muted-foreground">
              You picked {usage.requestedModel}
            </span>
          ) : null}
        </div>
      ) : null}
      {hasTokens(usage) ? (
        <MessageUsageGroup aria-label="Tokens">
          {tokenRow("Input", usage.inputTokens)}
          {tokenRow("Cache read", usage.cacheReadTokens)}
          {tokenRow("Cache write", usage.cacheWriteTokens)}
          {tokenRow("Output", usage.outputTokens)}
          {tokenRow("Reasoning", usage.reasoningTokens, { inset: true })}
          {tokenRow("Total", totalTokensOf(usage), { emphasis: true })}
        </MessageUsageGroup>
      ) : null}
      {usage.cost !== undefined || usage.creditMicros !== undefined ? (
        <MessageUsageGroup aria-label="Cost">
          {usage.cost !== undefined ? (
            <MessageUsageRow
              label="Cost"
              value={cost ?? "Price unavailable"}
              muted={cost === undefined || usage.cost === 0}
              emphasis={cost !== undefined}
            />
          ) : null}
          {usage.creditMicros !== undefined ? (
            <MessageUsageRow
              label="Credits charged"
              value={formatCredits(usage.creditMicros)}
              muted={usage.creditMicros === 0}
            />
          ) : null}
        </MessageUsageGroup>
      ) : null}
      {hasTiming ? (
        <MessageUsageGroup aria-label="Timing">
          {usage.durationMs !== undefined ? (
            <MessageUsageRow
              label="Duration"
              value={formatDuration(usage.durationMs)}
            />
          ) : null}
          {usage.timeToFirstTokenMs !== undefined ? (
            <MessageUsageRow
              label="Time to first token"
              value={formatDuration(usage.timeToFirstTokenMs)}
            />
          ) : null}
        </MessageUsageGroup>
      ) : null}
      {hasCalls ? (
        <MessageUsageGroup aria-label="Calls">
          {usage.modelCalls !== undefined ? (
            <MessageUsageRow
              label="Model calls"
              value={formatTokenCount(usage.modelCalls)}
              muted={usage.modelCalls === 0}
            />
          ) : null}
          {usage.toolCalls !== undefined ? (
            <MessageUsageRow
              label="Tool calls"
              value={formatTokenCount(usage.toolCalls)}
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
};
