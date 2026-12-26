"use client";

import type { Collapsible as CollapsiblePrimitive } from "@base-ui/react/collapsible";
import { cn } from "cn";
import {
  BanIcon,
  BookmarkIcon,
  BrainIcon,
  CircleCheckIcon,
  CircleXIcon,
  HourglassIcon,
  type LucideIcon,
  PlugIcon,
  RotateCcwIcon,
  SparklesIcon,
  UnplugIcon,
  WrenchIcon,
} from "lucide-react";
import { useLocale, useTranslations } from "next-intl";
import {
  type ComponentProps,
  createContext,
  type ReactNode,
  use,
  useEffect,
  useEffectEvent,
  useState,
} from "react";
import {
  CodeBlock,
  CodeBlockActions,
  CodeBlockContent,
  CodeBlockCopyButton,
  CodeBlockFooter,
  CodeBlockHeader,
  CodeBlockLine,
  CodeBlockTitle,
} from "@/components/ui/code-block";
import {
  Collapsible,
  CollapsibleContent,
  CollapsibleIndicator,
  CollapsibleTrigger,
} from "@/components/ui/collapsible";
import {
  Drawer,
  DrawerBody,
  DrawerContent,
  DrawerDescription,
  DrawerHeader,
  DrawerTitle,
} from "@/components/ui/drawer";
import { useUsageFormat } from "@/components/ui/message-usage";
import {
  Sheet,
  SheetBody,
  SheetContent,
  SheetDescription,
  SheetHeader,
  SheetTitle,
} from "@/components/ui/sheet";
import { Skeleton } from "@/components/ui/skeleton";
import { Spinner } from "@/components/ui/spinner";
import { useHighlightedCode } from "@/hooks/use-highlighted-code";
import { intlLocale, type Locale } from "@/i18n/config";

import type {
  ChatRunDetails,
  RunData,
  RunErrorStep,
  RunEventStep,
  RunInspectorProps,
  RunModelStep,
  RunStep,
  RunStepStatus,
  RunToolPayload,
  RunToolStep,
  RunTurn,
} from "./run-inspector";

// The run inspector's panel and what it shows, loaded when an admin first
// opens it (`run-inspector.tsx` has the composition and the data types).

type Loaded<Value> =
  { state: "loading" } | { state: "error" } | { state: "ready"; value: Value };

/**
 * Reads JSON from `url` while `active`, again each time it turns active
 * (what was read before stays until then). Never another address's answer.
 */
function useLoaded<Value>(
  url: string | null,
  active: boolean,
  fetcher: RunInspectorProps["fetcher"],
): Loaded<Value> {
  const [last, setLast] = useState<{
    url: string;
    loaded: Loaded<Value>;
  } | null>(null);
  const read = useEffectEvent((address: string) => (fetcher ?? fetch)(address));
  useEffect(() => {
    if (!(url && active)) {
      return;
    }
    let cancelled = false;
    (async (): Promise<Loaded<Value>> => {
      const response = await read(url);
      return response?.ok
        ? { state: "ready", value: (await response.json()) as Value }
        : { state: "error" };
    })()
      .catch((): Loaded<Value> => ({ state: "error" }))
      .then((loaded) => {
        if (!cancelled) {
          setLast({ url, loaded });
        }
      });
    return () => {
      cancelled = true;
    };
  }, [url, active]);
  return last && last.url === url ? last.loaded : { state: "loading" };
}

/** Where a step reads its payload from. */
const PayloadContext = createContext<
  Pick<RunInspectorProps, "url" | "fetcher">
>({ url: null });

// The panel: a side sheet from `md`, a bottom drawer below.
export function RunInspectorPanel({
  open,
  onOpenChange,
  url,
  description,
  fetcher,
  isMobile,
}: RunInspectorProps & { isMobile: boolean }) {
  const t = useTranslations("usage.runInspector");
  const details = useLoaded<ChatRunDetails>(url, open, fetcher);
  const title = t("title");
  const content = (
    <PayloadContext value={{ url, fetcher }}>
      {details.state === "ready" ? (
        <RunInspectorChat details={details.value} />
      ) : details.state === "error" ? (
        <RunInspectorError>{t("loadFailed")}</RunInspectorError>
      ) : (
        <RunInspectorSkeleton />
      )}
    </PayloadContext>
  );

  if (isMobile) {
    return (
      <Drawer open={open} onOpenChange={onOpenChange} showSwipeHandle>
        <DrawerContent
          data-slot="run-inspector"
          className="[--drawer-height:85dvh]"
        >
          <DrawerHeader>
            <DrawerTitle className="text-base font-medium">{title}</DrawerTitle>
            {description ? (
              <DrawerDescription className="line-clamp-2 wrap-anywhere">
                {description}
              </DrawerDescription>
            ) : null}
          </DrawerHeader>
          <DrawerBody className="flex flex-col gap-5 pb-6 select-text">
            {content}
          </DrawerBody>
        </DrawerContent>
      </Drawer>
    );
  }

  return (
    <Sheet open={open} onOpenChange={onOpenChange}>
      <SheetContent
        data-slot="run-inspector"
        side="right"
        className="w-lg gap-4 px-0 pb-0"
      >
        <SheetHeader className="px-6 pe-14">
          <SheetTitle>{title}</SheetTitle>
          {description ? (
            <SheetDescription className="line-clamp-2 wrap-anywhere">
              {description}
            </SheetDescription>
          ) : null}
        </SheetHeader>
        <SheetBody className="mx-0 flex flex-col gap-5 px-6 pb-6 text-foreground">
          {content}
        </SheetBody>
      </SheetContent>
    </Sheet>
  );
}

function RunInspectorSkeleton() {
  return (
    <div className="flex flex-col gap-3" aria-busy="true">
      <div className="grid grid-cols-2 gap-1.5 sm:grid-cols-4">
        <Skeleton className="h-15 rounded-xl" />
        <Skeleton className="h-15 rounded-xl" />
        <Skeleton className="h-15 rounded-xl" />
        <Skeleton className="h-15 rounded-xl" />
      </div>
      <Skeleton className="h-12 rounded-xl" />
      <Skeleton className="h-12 rounded-xl" />
    </div>
  );
}

function RunInspectorError({ className, ...props }: ComponentProps<"p">) {
  return (
    <p
      data-slot="run-inspector-error"
      className={cn(
        "rounded-xl bg-danger-soft px-3 py-2 font-mono text-xs wrap-anywhere text-danger-soft-foreground",
        className,
      )}
      {...props}
    />
  );
}

// ---------------------------------------------------------------- chat ----

function sumOf(
  turns: readonly RunTurn[],
  value: (turn: RunTurn) => number | null | undefined,
): number {
  return turns.reduce((sum, turn) => sum + (value(turn) ?? 0), 0);
}

/** Every turn as one run, for the totals. */
function totalsOf(turns: readonly RunTurn[]): RunData {
  const cost = sumOf(turns, (turn) => turn.cost);
  const unpricedCalls = sumOf(turns, (turn) => turn.unpricedCalls);
  return {
    durationMs: sumOf(turns, (turn) => turn.durationMs),
    totalTokens: sumOf(turns, (turn) => turn.totalTokens),
    cost: cost === 0 && unpricedCalls > 0 ? null : cost,
    currency: turns[0]?.currency,
    unpricedCalls,
    interruptedCalls: sumOf(turns, (turn) => turn.interruptedCalls),
    steps: turns.flatMap((turn) => turn.steps),
  };
}

/** The whole chat: its totals, then a row per turn, the last one open. */
export function RunInspectorChat({ details }: { details: ChatRunDetails }) {
  const t = useTranslations("usage.runInspector");
  const { turns } = details;
  if (turns.length === 0) {
    return <p className="text-sm text-muted-foreground">{t("empty")}</p>;
  }
  return (
    <>
      <RunInspectorSummary run={totalsOf(turns)} />
      <ol aria-label={t("turns")} className="flex min-w-0 flex-col gap-1.5">
        {turns.map((turn, index) => (
          <RunInspectorTurn
            key={turn.id}
            turn={turn}
            defaultOpen={index === turns.length - 1}
          />
        ))}
      </ol>
    </>
  );
}

function RunInspectorTurn({
  turn,
  defaultOpen,
}: {
  turn: RunTurn;
  defaultOpen: boolean;
}) {
  const t = useTranslations("usage.runInspector");
  const format = useUsageFormat();
  const locale = useLocale();
  // The last turn may no longer be the last when the chat is read again.
  const [initiallyOpen] = useState(defaultOpen);
  const errors = turn.steps.filter((step) => step.status === "error").length;
  const facts = [
    turn.trigger === "regenerate" ? t("regenerated") : null,
    new Intl.DateTimeFormat(intlLocale(locale), {
      dateStyle: "medium",
      timeStyle: "short",
    }).format(new Date(turn.startedAt)),
    turn.durationMs === undefined
      ? t("running")
      : format.duration(turn.durationMs),
    format.cost(turn.cost, turn.currency),
  ].filter(Boolean);
  return (
    <li
      data-slot="run-inspector-turn"
      className="min-w-0 rounded-2xl border border-separator"
    >
      <Collapsible defaultOpen={initiallyOpen}>
        <CollapsibleTrigger className="flex w-full min-w-0 cursor-pointer items-center gap-3 rounded-2xl px-3.5 py-2.5 text-start [transition:background-color_150ms_var(--ease-out-quint)] hover:bg-default/60 motion-reduce:transition-none">
          <span className="flex min-w-0 flex-1 flex-col gap-0.5">
            <span
              data-slot="run-inspector-turn-title"
              className="truncate text-sm leading-5 font-medium"
            >
              {turn.trigger === "compact"
                ? t("purpose.compaction")
                : (turn.prompt ?? t("noText"))}
            </span>
            <span className="truncate text-xs text-muted-foreground tabular-nums">
              {errors ? (
                <span className="text-danger">
                  {t("failedCount", { errors })}
                  {" · "}
                </span>
              ) : null}
              {facts.join(" · ")}
            </span>
          </span>
          <CollapsibleIndicator className="ms-0 size-3.5 text-muted-foreground" />
        </CollapsibleTrigger>
        <CollapsibleContent>
          <div className="flex min-w-0 flex-col gap-2 px-1 pb-2">
            <p className="px-2.5 text-xs wrap-anywhere text-muted-foreground">
              {[
                turn.model ?? turn.requestedModel,
                turn.model && turn.requestedModel
                  ? t("requested", { model: turn.requestedModel })
                  : null,
                t("effort", { effort: turn.effort }),
                turn.bypass ? t("bypass") : null,
              ]
                .filter(Boolean)
                .join(" · ")}
            </p>
            <RunInspectorTimeline durationMs={turn.durationMs}>
              {turn.steps.map((step) => (
                <RunInspectorStep key={step.id} step={step} />
              ))}
            </RunInspectorTimeline>
          </div>
        </CollapsibleContent>
      </Collapsible>
    </li>
  );
}

// ------------------------------------------------------------- summary ----

const RunContext = createContext<{ durationMs?: number }>({});

function RunInspectorStat({
  label,
  value,
  muted = false,
}: {
  label: ReactNode;
  value: ReactNode;
  muted?: boolean;
}) {
  return (
    <div
      data-slot="run-inspector-stat"
      className="flex min-w-0 flex-col gap-0.5 rounded-xl bg-fill px-3 py-2.5"
    >
      <dt className="truncate text-[11px] font-medium text-muted-foreground">
        {label}
      </dt>
      <dd
        className={cn(
          "truncate text-[15px] leading-5 font-medium text-foreground tabular-nums",
          muted && "text-muted-foreground",
        )}
      >
        {value}
      </dd>
    </div>
  );
}

function RunInspectorSummary({
  run,
  className,
  ...props
}: ComponentProps<"section"> & { run: RunData }) {
  const t = useTranslations("usage.runInspector");
  const format = useUsageFormat();
  const cost = format.cost(run.cost, run.currency);
  const modelCalls = run.steps.filter((step) => step.type === "model").length;
  const toolCalls = run.steps.filter((step) => step.type === "tool").length;
  const errors = run.steps.filter((step) => step.status === "error").length;

  return (
    <section
      data-slot="run-inspector-summary"
      aria-label={t("totals")}
      className={cn("flex flex-col gap-3", className)}
      {...props}
    >
      <dl className="grid grid-cols-2 gap-1.5 sm:grid-cols-4">
        <RunInspectorStat
          label={t("duration")}
          value={
            run.durationMs === undefined ? "—" : format.duration(run.durationMs)
          }
          muted={run.durationMs === undefined}
        />
        <RunInspectorStat
          label={t("tokens")}
          value={
            run.totalTokens === undefined
              ? "—"
              : format.tokenCount(run.totalTokens)
          }
          muted={run.totalTokens === undefined}
        />
        <RunInspectorStat
          label={t("cost")}
          value={cost ?? t("unknown")}
          muted={cost === undefined}
        />
        <RunInspectorStat
          label={t("steps")}
          value={
            <span
              title={
                errors
                  ? t("stepsTitleFailed", { modelCalls, toolCalls, errors })
                  : t("stepsTitle", { modelCalls, toolCalls })
              }
            >
              {format.tokenCount(run.steps.length)}
              {errors ? (
                <span className="ms-1.5 text-xs font-normal text-danger">
                  {t("failedCount", { errors })}
                </span>
              ) : null}
            </span>
          }
        />
      </dl>
      {run.interruptedCalls ? (
        <p
          data-slot="run-inspector-interrupted"
          className="text-xs text-muted-foreground text-pretty"
        >
          {t("interrupted", { count: run.interruptedCalls })}
        </p>
      ) : null}
      {run.unpricedCalls ? (
        <p className="text-xs text-muted-foreground text-pretty">
          {t("unpriced", { count: run.unpricedCalls })}
        </p>
      ) : null}
    </section>
  );
}

// ------------------------------------------------------------ timeline ----

function RunInspectorTimeline({
  durationMs,
  className,
  children,
  ...props
}: ComponentProps<"ol"> & {
  /** Length of the run, for the waterfall bars. */
  durationMs?: number;
}) {
  const t = useTranslations("usage.runInspector");
  return (
    <RunContext value={{ durationMs }}>
      <ol
        data-slot="run-inspector-timeline"
        aria-label={t("steps")}
        className={cn("flex min-w-0 flex-col", className)}
        {...props}
      >
        {children}
      </ol>
    </RunContext>
  );
}

const statusIcons: Partial<Record<RunStepStatus, LucideIcon>> = {
  error: CircleXIcon,
  retried: RotateCcwIcon,
  interrupted: UnplugIcon,
  waiting: HourglassIcon,
  skipped: BanIcon,
};

function stepIcon(step: RunStep): LucideIcon {
  const status = statusIcons[step.status];
  if (status) {
    return status;
  }
  switch (step.type) {
    case "tool":
      return WrenchIcon;
    case "event":
      return step.event === "memory" ? BookmarkIcon : PlugIcon;
    case "error":
      return CircleXIcon;
    default:
      return step.reasoningTokens ? BrainIcon : SparklesIcon;
  }
}

function StepMark({ step }: { step: RunStep }) {
  const Icon = stepIcon(step);
  return (
    <span
      data-slot="run-inspector-step-mark"
      aria-hidden="true"
      className={cn(
        "relative z-10 flex size-4.5 shrink-0 items-center justify-center rounded-full bg-foreground/7 text-muted-foreground [&>svg]:size-3",
        "group-data-[status=error]/run-step:bg-danger-soft group-data-[status=error]/run-step:text-danger-soft-foreground",
        "group-data-[status=running]/run-step:bg-primary-soft group-data-[status=running]/run-step:text-primary-soft-foreground",
        "group-data-[status=retried]/run-step:border group-data-[status=retried]/run-step:border-dashed group-data-[status=retried]/run-step:border-muted-foreground/60 group-data-[status=retried]/run-step:bg-transparent",
        "group-data-[status=interrupted]/run-step:bg-warning-soft group-data-[status=interrupted]/run-step:text-warning-soft-foreground",
      )}
    >
      {step.status === "running" ? <Spinner className="size-3" /> : <Icon />}
    </span>
  );
}

// Waterfall bar color: model calls in primary, tools muted, failures danger.
const barTone: Record<
  RunStep["type"] | Exclude<RunStepStatus, "success">,
  string
> = {
  model: "bg-primary/50",
  tool: "bg-muted-foreground/45",
  event: "bg-muted-foreground/45",
  waiting: "bg-muted-foreground/30",
  skipped: "bg-muted-foreground/30",
  running: "bg-primary/60",
  error: "bg-danger/60",
  retried: "bg-muted-foreground/30",
  interrupted: "bg-warning/60",
};

type RunInspectorTranslator = ReturnType<
  typeof useTranslations<"usage.runInspector">
>;

function stepTitle(step: RunStep, t: RunInspectorTranslator) {
  switch (step.type) {
    case "model":
      return step.model;
    case "error":
      return t("ended");
    case "tool":
      return step.name;
    default:
      return step.event === "memory" ? t("memory") : (step.name ?? "");
  }
}

function modelFacts(
  step: RunModelStep,
  t: RunInspectorTranslator,
  format: ReturnType<typeof useUsageFormat>,
): string[] {
  const facts: string[] = [];
  if (step.purpose) facts.push(t(`purpose.${step.purpose}`));
  if (step.status === "retried") facts.push(t("failedRetried"));
  // Short: the facts line truncates on phones. The summary explains.
  if (step.status === "interrupted") facts.push(t("interruptedFact"));
  // An interrupted call cut off before its response started measured
  // nothing: no token line.
  const measured = step.status !== "interrupted" || step.usage === "partial";
  if (
    measured &&
    (step.inputTokens !== undefined || step.outputTokens !== undefined)
  ) {
    const input = format.tokenCount(
      (step.inputTokens ?? 0) +
        (step.cacheReadTokens ?? 0) +
        (step.cacheWriteTokens ?? 0),
    );
    facts.push(
      step.status === "interrupted"
        ? t("tokensIn", { input })
        : t("tokensInOut", {
            input,
            output: format.tokenCount(step.outputTokens ?? 0),
          }),
    );
  }
  const cost = format.cost(step.cost);
  if (cost) facts.push(cost);
  if (step.finishReason) facts.push(step.finishReason);
  return facts;
}

const TOOL_STATUS_KEYS = {
  running: "running",
  success: "succeeded",
  error: "failed",
  retried: "failedRetried",
  interrupted: "interruptedFact",
  waiting: "waiting",
  skipped: "skipped",
} as const satisfies Record<RunStepStatus, string>;

function toolFacts(
  step: RunToolStep,
  t: RunInspectorTranslator,
  format: ReturnType<typeof useUsageFormat>,
): string[] {
  return [
    step.target,
    step.note ?? t(TOOL_STATUS_KEYS[step.status]),
    step.approved ? t("approved") : undefined,
    format.cost(step.cost),
  ].filter((fact): fact is string => Boolean(fact));
}

function eventFacts(
  step: RunEventStep,
  t: RunInspectorTranslator,
  format: ReturnType<typeof useUsageFormat>,
): string[] {
  return [
    step.units === undefined
      ? undefined
      : t("units", { count: step.units, unit: step.unit ?? "request" }),
    format.cost(step.cost),
  ].filter((fact): fact is string => Boolean(fact));
}

function stepFacts(
  step: RunStep,
  t: RunInspectorTranslator,
  format: ReturnType<typeof useUsageFormat>,
) {
  if (step.type === "event") {
    return eventFacts(step, t, format).join(" · ");
  }
  if (step.type === "error") {
    return step.error;
  }
  if (step.status === "error" && step.error) {
    return step.type === "tool" && step.target
      ? `${step.target} · ${step.error}`
      : step.error;
  }
  const facts =
    step.type === "model"
      ? modelFacts(step, t, format)
      : toolFacts(step, t, format);
  if (step.attempt && (step.attempt > 1 || step.status === "retried")) {
    facts.unshift(t("attempt", { attempt: step.attempt }));
  }
  return facts.join(" · ");
}

// One step: a row button with the mark, title, duration and facts, which
// opens to its details. An event has none: its line says it all.
function RunInspectorStep({
  step,
  className,
  ...props
}: Omit<CollapsiblePrimitive.Root.Props, "children"> & {
  step: RunStep;
}) {
  const { durationMs: runDuration } = use(RunContext);
  const t = useTranslations("usage.runInspector");
  const format = useUsageFormat();
  const showBar =
    runDuration !== undefined &&
    runDuration > 0 &&
    step.offsetMs !== undefined &&
    step.durationMs !== undefined;
  const barStart = showBar
    ? Math.min(Math.max((step.offsetMs ?? 0) / runDuration, 0), 1)
    : 0;
  const barWidth = showBar
    ? Math.min(
        Math.max((step.durationMs ?? 0) / runDuration, 0.01),
        1 - barStart,
      )
    : 0;

  const row = (
    <>
      <span className="flex h-5 items-center">
        <StepMark step={step} />
      </span>
      <span className="flex min-w-0 flex-1 flex-col gap-0.5">
        <span className="flex min-w-0 items-center gap-2">
          <span
            data-slot="run-inspector-step-title"
            className={cn(
              "min-w-0 truncate text-sm leading-5 text-foreground/86",
              step.type === "tool" && "font-mono text-[13px]",
              step.status === "running" &&
                "font-medium text-foreground heroui-shimmer",
              (step.status === "retried" || step.status === "skipped") &&
                "text-muted-foreground",
            )}
          >
            {stepTitle(step, t)}
          </span>
          {step.durationMs === undefined ? null : (
            <span className="ms-auto shrink-0 text-xs text-muted-foreground tabular-nums">
              {format.duration(step.durationMs)}
            </span>
          )}
          {step.type === "event" ? null : (
            <CollapsibleIndicator
              className={cn(
                "size-3.5 text-muted-foreground",
                step.durationMs !== undefined && "ms-0",
              )}
            />
          )}
        </span>
        <span
          data-slot="run-inspector-step-facts"
          className={cn(
            "truncate text-xs text-muted-foreground tabular-nums empty:hidden",
            step.status === "error" && "text-danger",
          )}
        >
          {stepFacts(step, t, format)}
        </span>
        {showBar ? (
          <span
            aria-hidden="true"
            className="relative mt-1.5 h-0.5 w-full overflow-hidden rounded-full bg-foreground/6"
          >
            <span
              className={cn(
                "absolute inset-y-0 rounded-full",
                barTone[step.status === "success" ? step.type : step.status],
              )}
              style={{
                insetInlineStart: `${barStart * 100}%`,
                width: `${barWidth * 100}%`,
              }}
            />
          </span>
        ) : null}
      </span>
    </>
  );

  return (
    <li
      data-slot="run-inspector-step"
      data-type={step.type}
      data-status={step.status}
      className={cn(
        "group/run-step relative pb-1 last:pb-0",
        // The rail: from under this mark to the next one.
        "before:absolute before:start-[18.5px] before:top-7 before:-bottom-2 before:border-s before:border-muted-foreground/26 last:before:hidden data-[status=running]:before:border-dashed data-[status=running]:before:border-muted-foreground/45",
        className,
      )}
    >
      {step.type === "event" ? (
        <div className="flex min-w-0 items-start gap-3 px-2.5 py-2">{row}</div>
      ) : (
        <Collapsible {...props}>
          <CollapsibleTrigger
            data-slot="run-inspector-step-trigger"
            className="group/run-step-trigger flex w-full min-w-0 cursor-pointer items-start gap-3 rounded-xl px-2.5 py-2 text-start [transition:background-color_150ms_var(--ease-out-quint)] hover:bg-default/60 focus-visible:focus-ring aria-expanded:bg-default/40 motion-reduce:transition-none"
          >
            {row}
          </CollapsibleTrigger>
          <CollapsibleContent data-slot="run-inspector-step-content">
            <div className="flex min-w-0 flex-col gap-3 ps-10.5 pe-2.5 pt-1 pb-3">
              <RunInspectorDetails step={step} />
            </div>
          </CollapsibleContent>
        </Collapsible>
      )}
    </li>
  );
}

function RunInspectorDetails({
  step,
}: {
  step: RunModelStep | RunToolStep | RunErrorStep;
}) {
  switch (step.type) {
    case "model":
      return <RunInspectorModelDetails step={step} />;
    case "tool":
      return <RunInspectorToolDetails step={step} />;
    default:
      return (
        <RunInspectorError>
          {step.error}
          {step.errorDetail ? (
            <span className="mt-1 block opacity-80">{step.errorDetail}</span>
          ) : null}
        </RunInspectorError>
      );
  }
}

function DetailRow({
  label,
  value,
  inset,
  muted,
}: {
  label: ReactNode;
  value: ReactNode;
  inset?: boolean;
  muted?: boolean;
}) {
  return (
    <div className="contents">
      <dt className={cn("text-muted-foreground", inset && "ps-3")}>{label}</dt>
      <dd
        className={cn(
          "min-w-0 text-end wrap-anywhere text-foreground tabular-nums",
          muted && "text-muted-foreground",
        )}
      >
        {value}
      </dd>
    </div>
  );
}

function tokenDetail(
  label: string,
  value: number | undefined,
  format: ReturnType<typeof useUsageFormat>,
  inset = false,
) {
  if (value === undefined) return null;
  return (
    <DetailRow
      key={label}
      label={label}
      value={format.tokenCount(value)}
      inset={inset}
      muted={value === 0}
    />
  );
}

const detailListClassName =
  "grid empty:hidden grid-cols-[minmax(0,1fr)_auto] gap-x-4 gap-y-1 rounded-xl bg-fill px-3 py-2.5 text-xs";

function RunInspectorModelDetails({ step }: { step: RunModelStep }) {
  const t = useTranslations("usage.runInspector");
  const format = useUsageFormat();
  const cost = format.cost(step.cost);
  return (
    <>
      {step.error ? <RunInspectorError>{step.error}</RunInspectorError> : null}
      <dl className={detailListClassName} aria-label={t("tokens")}>
        {tokenDetail(t("input"), step.inputTokens, format)}
        {tokenDetail(t("cacheRead"), step.cacheReadTokens, format)}
        {tokenDetail(t("cacheWrite"), step.cacheWriteTokens, format)}
        {tokenDetail(t("output"), step.outputTokens, format)}
        {tokenDetail(t("reasoning"), step.reasoningTokens, format, true)}
        {step.cost !== undefined ? (
          <DetailRow
            label={t("cost")}
            value={cost ?? t("priceUnavailable")}
            muted={cost === undefined}
          />
        ) : null}
      </dl>
      <dl className={detailListClassName} aria-label={t("latency")}>
        {step.durationMs !== undefined ? (
          <DetailRow
            label={t("duration")}
            value={format.duration(step.durationMs)}
          />
        ) : null}
        {step.timeToFirstTokenMs !== undefined ? (
          <DetailRow
            label={t("timeToFirstToken")}
            value={format.duration(step.timeToFirstTokenMs)}
          />
        ) : null}
        {step.finishReason ? (
          <DetailRow
            label={t("finishReason")}
            value={<span className="font-mono">{step.finishReason}</span>}
          />
        ) : null}
        {step.requestId ? (
          <DetailRow
            label={t("request")}
            value={
              <span className="font-mono select-all">{step.requestId}</span>
            }
          />
        ) : null}
      </dl>
    </>
  );
}

function RunInspectorToolDetails({ step }: { step: RunToolStep }) {
  const { url, fetcher } = use(PayloadContext);
  const t = useTranslations("usage.runInspector");
  const lazy = step.payload === "lazy";
  // Rows mount their details only while open: fetched when asked for.
  const loaded = useLoaded<RunToolPayload>(
    lazy && url ? `${url}/tools/${encodeURIComponent(step.id)}` : null,
    lazy,
    fetcher,
  );
  const error = step.error ? (
    <RunInspectorError>{step.error}</RunInspectorError>
  ) : null;
  if (lazy && loaded.state !== "ready") {
    return (
      <>
        {error}
        {loaded.state === "error" ? (
          <RunInspectorError>{t("payloadFailed")}</RunInspectorError>
        ) : (
          <Skeleton aria-busy="true" className="h-24 rounded-xl" />
        )}
      </>
    );
  }
  const { input, output } = loaded.state === "ready" ? loaded.value : step;
  return (
    <>
      {input !== undefined ? (
        <RunInspectorPayload label={t("input")} value={input} />
      ) : null}
      {error}
      {output !== undefined ? (
        <RunInspectorPayload label={t("output")} value={output} />
      ) : null}
      {input === undefined && output === undefined && !step.error ? (
        <p className="text-xs text-muted-foreground">
          {step.status === "running" ? t("waitingForOutput") : t("noPayload")}
        </p>
      ) : null}
    </>
  );
}

// ------------------------------------------------------------- payload ----

const HIGHLIGHT_LIMIT = 24_000;
const INITIAL_LINES = 120;
const MORE_LINES = 500;
/** Lines longer than this are cut (a minified blob is one huge line). */
const LINE_LIMIT = 2_000;

function stringify(value: unknown) {
  if (typeof value === "string") return value;
  try {
    return JSON.stringify(value, null, 2) ?? String(value);
  } catch {
    return String(value);
  }
}

const sizeFormats = new Map<
  Locale,
  { whole: Intl.NumberFormat; tenths: Intl.NumberFormat }
>();

function sizeLabel(length: number, locale: Locale, t: RunInspectorTranslator) {
  let formats = sizeFormats.get(locale);
  if (!formats) {
    const tag = intlLocale(locale);
    formats = {
      whole: new Intl.NumberFormat(tag, {
        maximumFractionDigits: 0,
        useGrouping: false,
      }),
      tenths: new Intl.NumberFormat(tag, {
        minimumFractionDigits: 1,
        maximumFractionDigits: 1,
        useGrouping: false,
      }),
    };
    sizeFormats.set(locale, formats);
  }
  if (length < 1000) {
    return t("sizeChars", { size: formats.whole.format(length) });
  }
  if (length < 1_000_000) {
    const kb = length / 1000;
    return t("sizeKb", {
      size: (length < 10_000 ? formats.tenths : formats.whole).format(kb),
    });
  }
  return t("sizeMb", { size: formats.tenths.format(length / 1_000_000) });
}

// A tool input or output: highlighted JSON when small, plain text when big,
// cut to the first lines with "Show more" / "Show all".
function RunInspectorPayload({
  label,
  value,
  language = "json",
  className,
}: {
  label: ReactNode;
  /** An object (pretty-printed as JSON) or text. */
  value: unknown;
  language?: string;
  className?: string;
}) {
  const locale = useLocale();
  const t = useTranslations("usage.runInspector");
  const format = useUsageFormat();
  const text = stringify(value);
  const small = text.length <= HIGHLIGHT_LIMIT;
  const highlighted = useHighlightedCode(
    small ? text : "",
    typeof value === "string" ? "text" : language,
  );
  const [limit, setLimit] = useState(INITIAL_LINES);

  const lines: readonly ReactNode[] = small
    ? highlighted
    : text
        .split("\n", limit + 1)
        .map((line) =>
          line.length > LINE_LIMIT ? `${line.slice(0, LINE_LIMIT)} …` : line,
        );
  const totalLines = small ? lines.length : countLines(text);
  const shown = lines.slice(0, limit);
  const hiddenLines = Math.max(totalLines - shown.length, 0);

  return (
    <div data-slot="run-inspector-payload" className={cn("min-w-0", className)}>
      <CodeBlock size="sm">
        <CodeBlockHeader>
          <CodeBlockTitle className="font-medium tracking-wide uppercase">
            {label}
          </CodeBlockTitle>
          <span className="ms-auto text-[11px] text-muted-foreground tabular-nums">
            {sizeLabel(text.length, locale, t)}
          </span>
          <CodeBlockActions className="ms-0">
            <CodeBlockCopyButton value={text} />
          </CodeBlockActions>
        </CodeBlockHeader>
        <CodeBlockContent className="max-h-80 overscroll-contain">
          {shown.map((line, index) => (
            // biome-ignore lint/suspicious/noArrayIndexKey: code lines are positional and never reorder
            <CodeBlockLine key={index}>{line}</CodeBlockLine>
          ))}
        </CodeBlockContent>
        {hiddenLines > 0 ? (
          <CodeBlockFooter className="justify-between pt-1">
            <span className="tabular-nums">
              {t("moreLines", {
                count: hiddenLines,
                lines: format.tokenCount(hiddenLines),
              })}
            </span>
            <span className="flex gap-1">
              <PayloadButton onClick={() => setLimit(limit + MORE_LINES)}>
                {t("showMore")}
              </PayloadButton>
              {hiddenLines > MORE_LINES ? (
                <PayloadButton onClick={() => setLimit(totalLines)}>
                  {t("showAll")}
                </PayloadButton>
              ) : null}
            </span>
          </CodeBlockFooter>
        ) : null}
      </CodeBlock>
    </div>
  );
}

function countLines(text: string) {
  let count = 1;
  for (
    let index = text.indexOf("\n");
    index !== -1;
    index = text.indexOf("\n", index + 1)
  ) {
    count++;
  }
  return count;
}

function PayloadButton(props: ComponentProps<"button">) {
  return (
    <button
      type="button"
      className="relative inline-flex h-6 cursor-pointer items-center rounded-lg px-2 text-xs font-medium text-foreground no-highlight outline-none [transition:background-color_150ms_var(--ease-out-quint)] after:absolute after:-inset-y-1 hover:bg-default focus-visible:focus-ring motion-reduce:transition-none"
      {...props}
    />
  );
}
