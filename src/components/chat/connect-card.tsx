"use client";

import { cn } from "cn";
import {
  ArrowRightIcon,
  ArrowUpRightIcon,
  CheckIcon,
  PlugIcon,
  PlusIcon,
  RotateCcwIcon,
} from "lucide-react";
import { useLocale, useTranslations } from "next-intl";
import { useEffect, useState } from "react";
import { ConnectionLogo } from "@/components/connections/connection-logo";
import { Button, buttonVariants } from "@/components/ui/button";
import { Spinner } from "@/components/ui/spinner";
import type {
  ComposioManageConnectionsInput,
  ManageConnectionsOutput,
} from "@/lib/ai/tools/schemas";
import { listenForConnectionChanges } from "@/lib/connections/broadcast";
import {
  type ConnectRow,
  continuedApps,
  type HeadingKind,
  headingOf,
  isSettled,
  type LiveStatuses,
  MANAGE_CONNECTIONS_TOOL,
  mergedConnections,
  rowsOf,
} from "./connect-card-state";
import { type ConnectAttempt, openConnectTab } from "./open-connect-tab";
import { ToolPart, type ToolPartData } from "./tool-part";
import { listOf, toolkitDisplayName } from "./tool-presentation";
import {
  type LiveConnections,
  useLiveConnections,
} from "./use-live-connections";

/*
 * `COMPOSIO_MANAGE_CONNECTIONS` in a message: the apps the assistant needs,
 * one row each (logo, name, state, action), on the questionnaire's surface.
 *
 * - The card is as big as what it asks of the user. With something to
 *   connect, retry or explain it is the card of rows; while the tool runs,
 *   and once every app is connected or needs no sign-in (`isSettled`), it
 *   is one short line (`CompactLine`): a result is not a task.
 * - The stored output is a snapshot from when the model called the tool;
 *   the card shows today's status (`useLiveConnections`), so it says
 *   "connected" in place once the user has connected, here or anywhere.
 * - Connect opens the provider's sign-in page in a new tab
 *   (`openConnectTab`); a blocked tab gets a plain link instead, a failure
 *   a calm sentence and the button again.
 * - Once every app the model asked for is connected, on the chat's latest
 *   finished answer, "Continue" sends a short message for the user through
 *   the chat's normal send path. Never sent automatically. It is one
 *   button at the end of the answer (`ConnectContinue`), not in the card:
 *   that is where reading ends, and one button speaks for every app the
 *   answer asked for.
 * - The message reads today's status once for all its cards
 *   (`useMessageConnections`) and hands it to each card and to "Continue".
 *
 * No link is ever in the message or the page until the user asks for one.
 *
 * Read by someone else (`readOnly`, an admin's audited view): the stored
 * snapshot in words, nothing else. No live status (it would be the
 * reader's own connections), no Connect, Retry or Continue, no link.
 *
 * Every word is the viewer's language (`chat.connect`, `chat.readOnly`),
 * worded from each row's status: the sentence stored in the tool's output
 * is for the model and is never shown. App names are data.
 */

type Attempts = Readonly<Record<string, ConnectAttempt>>;

type ConnectTranslator = ReturnType<typeof useTranslations<"chat.connect">>;

const IDLE: ConnectAttempt = { kind: "idle" };

/** The action of a row with nothing to connect: its state in words. */
function SettledAction({ row }: { row: ConnectRow }) {
  const t = useTranslations("chat.connect");
  if (row.status === "connected") {
    return (
      <span
        data-slot="connect-row-connected"
        className="inline-flex items-center gap-1.5 text-sm font-medium text-success-soft-foreground transition-[opacity,scale] duration-200 ease-out starting:scale-95 starting:opacity-0 motion-reduce:transition-none"
      >
        <CheckIcon aria-hidden className="size-4" />
        {t("connected")}
      </span>
    );
  }
  if (row.status === "ready") {
    return (
      <span className="text-sm text-muted-foreground">{t("noSetup")}</span>
    );
  }
  return (
    <span className="text-sm text-muted-foreground">{t("notAvailable")}</span>
  );
}

function RowAction({
  row,
  attempt,
  checking,
  onConnect,
  onRetry,
}: {
  row: ConnectRow;
  attempt: ConnectAttempt;
  checking: boolean;
  onConnect: () => void;
  onRetry: () => void;
}) {
  const t = useTranslations("chat.connect");
  if (
    row.status === "connected" ||
    row.status === "ready" ||
    row.status === "unavailable" ||
    attempt.kind === "not-connectable"
  ) {
    return <SettledAction row={row} />;
  }
  if (row.status === "failed") {
    return (
      <Button
        size="sm"
        variant="ghost"
        aria-label={t("retryLabel", { app: row.name })}
        aria-disabled={checking || undefined}
        onClick={checking ? undefined : onRetry}
      >
        {checking ? <Spinner size="sm" /> : <RotateCcwIcon aria-hidden />}
        {t("retry")}
      </Button>
    );
  }
  if (attempt.kind === "blocked") {
    return (
      <a
        href={attempt.url}
        target="_blank"
        rel="noopener noreferrer"
        className={buttonVariants({ size: "sm" })}
        aria-label={t("openSignInLabel", { app: row.name })}
      >
        {t("openSignIn")}
        <ArrowUpRightIcon aria-hidden />
      </a>
    );
  }
  const opening = attempt.kind === "opening";
  return (
    <Button
      size="sm"
      variant={attempt.kind === "opened" ? "tertiary" : "default"}
      aria-label={t("connectLabel", { app: row.name })}
      aria-disabled={opening || undefined}
      data-pending={opening || undefined}
      onClick={opening ? undefined : onConnect}
    >
      {opening ? <Spinner size="sm" /> : <PlusIcon aria-hidden />}
      {t("connect")}
    </Button>
  );
}

/** The quiet line under the app's name. */
function statusLine(
  row: ConnectRow,
  attempt: ConnectAttempt,
  t: ConnectTranslator,
): string {
  switch (row.status) {
    case "connected":
    case "ready":
    case "unavailable":
    case "failed":
      return t(`status.${row.status}`);
    default:
      break;
  }
  switch (attempt.kind) {
    case "opening":
    case "opened":
    case "blocked":
      return t(`status.${attempt.kind}`);
    case "error":
      return t(`errors.${attempt.reason}`);
    case "not-connectable":
      return t("status.unavailable");
    default:
      return t("status.notConnected");
  }
}

/** What a row says in a read-only view: what the model was told. */
function ReadOnlyLine({ row }: { row: ConnectRow }) {
  const t = useTranslations("chat.connect");
  const tReadOnly = useTranslations("chat.readOnly");
  return row.status === "needs-connection"
    ? tReadOnly("connectionRequested")
    : statusLine(row, IDLE, t);
}

function Row({
  row,
  attempt,
  checking,
  onConnect,
  onRetry,
  readOnly = false,
}: {
  row: ConnectRow;
  attempt: ConnectAttempt;
  checking: boolean;
  onConnect: () => void;
  onRetry: () => void;
  readOnly?: boolean;
}) {
  const t = useTranslations("chat.connect");
  const line = readOnly ? (
    <ReadOnlyLine row={row} />
  ) : (
    statusLine(row, attempt, t)
  );
  const tone =
    attempt.kind === "error" || attempt.kind === "not-connectable"
      ? "text-danger-soft-foreground"
      : "text-muted-foreground";
  // A sentence that explains (unavailable, an error) may wrap; the status
  // lines that change while the user watches stay on one line, so a row
  // never changes height when it flips.
  const wraps =
    readOnly ||
    row.status === "unavailable" ||
    attempt.kind === "blocked" ||
    attempt.kind === "error" ||
    attempt.kind === "not-connectable";
  return (
    <li
      data-slot="connect-row"
      data-toolkit={row.slug}
      data-status={row.status}
      className="flex min-h-15 items-center gap-3 px-3 py-2.5"
    >
      <ConnectionLogo name={row.name} logoUrl={row.logoUrl} size="sm" />
      <div className="flex min-w-0 flex-1 flex-col">
        <span
          className="truncate text-sm font-medium text-foreground"
          title={row.name}
        >
          {row.name}
        </span>
        <span
          className={cn(
            "text-xs",
            tone,
            wraps ? "text-pretty wrap-break-word" : "truncate",
          )}
        >
          {line}
        </span>
      </div>
      {readOnly &&
      row.status !== "connected" &&
      row.status !== "ready" ? null : (
        <div className="flex h-9 shrink-0 items-center md:h-8">
          {readOnly ? (
            <SettledAction row={row} />
          ) : (
            <RowAction
              row={row}
              attempt={attempt}
              checking={checking}
              onConnect={onConnect}
              onRetry={onRetry}
            />
          )}
        </div>
      )}
    </li>
  );
}

/** How many logos the one-line card shows; its words name the apps. */
const MAX_LINE_LOGOS = 3;

/**
 * The card as one line: a check in flight, or a result that asks nothing
 * of the user.
 */
function CompactLine({
  text,
  busy = false,
  before,
  after,
}: {
  text: string;
  busy?: boolean;
  /** Before the words: the logos or a spinner. */
  before: React.ReactNode;
  /** After them: the check. */
  after?: React.ReactNode;
}) {
  return (
    <div
      data-tool="COMPOSIO_MANAGE_CONNECTIONS"
      data-slot="connect-card"
      data-compact=""
      aria-busy={busy || undefined}
      className="flex min-h-11 w-fit max-w-full min-w-0 items-center gap-2.5 rounded-2xl bg-surface py-1 ps-2.5 pe-3 text-surface-foreground shadow-surface transition-opacity duration-200 ease-out starting:opacity-0 motion-reduce:transition-none md:min-h-10"
    >
      {before}
      <p
        className={cn(
          "min-w-0 text-sm text-pretty wrap-break-word",
          busy ? "text-muted-foreground" : "font-medium text-foreground",
        )}
      >
        {text}
      </p>
      {after}
    </div>
  );
}

function CardShell({
  heading,
  children,
}: {
  heading: string;
  children: React.ReactNode;
}) {
  return (
    <section
      data-tool="COMPOSIO_MANAGE_CONNECTIONS"
      data-slot="connect-card"
      aria-label={heading}
      className="flex w-full max-w-xl min-w-0 flex-col gap-1 rounded-3xl bg-surface p-2 text-surface-foreground shadow-surface"
    >
      <div className="flex items-start gap-2.5 px-2 pt-2 pb-1">
        <span
          aria-hidden
          className="mt-0.5 flex size-6 shrink-0 items-center justify-center rounded-lg bg-default text-muted-foreground"
        >
          <PlugIcon className="size-3.5" />
        </span>
        <h3 className="min-w-0 font-heading text-base font-semibold text-pretty wrap-break-word text-foreground">
          {heading}
        </h3>
      </div>
      <ul className="flex flex-col divide-y divide-separator overflow-hidden rounded-2xl bg-surface-secondary">
        {children}
      </ul>
    </section>
  );
}

export interface ConnectCardViewProps {
  rows: readonly ConnectRow[];
  attempts?: Attempts;
  /** A status read is in flight (the Retry spinner). */
  checking?: boolean;
  onConnect?: (slug: string) => void;
  onRetry?: () => void;
  /** Someone else's chat: the rows in words, no actions (see above). */
  readOnly?: boolean;
}

type HeadingTranslator = ReturnType<
  typeof useTranslations<"chat.connect.heading">
>;

/** A heading that names its apps (the plural ones agree with how many). */
function namedHeading(
  t: HeadingTranslator,
  kind: HeadingKind,
  apps: string,
  count: number,
): string {
  switch (kind) {
    case "connected":
    case "ready":
      return t(kind, { apps, count });
    default:
      return t(kind, { apps });
  }
}

/** The card's heading in words (see `headingOf`). */
function useHeading(rows: readonly ConnectRow[], readOnly: boolean): string {
  const t = useTranslations("chat.connect.heading");
  const tReadOnly = useTranslations("chat.readOnly");
  const locale = useLocale();
  const heading = headingOf(rows);
  if (!heading) {
    return t("other");
  }
  const { kind, names, count } = heading;
  const apps = names ? listOf(names, locale) : null;
  if (kind === "connect" && readOnly) {
    // Not an instruction to the reader: what the user was asked.
    return apps
      ? tReadOnly("connectApps", { apps })
      : tReadOnly("connectAppsCount", { count });
  }
  return apps
    ? namedHeading(t, kind, apps, count)
    : t(`${kind}Count`, { count });
}

/** Presentational: the storyboard renders every state from fixtures. */
export function ConnectCardView({
  rows,
  attempts = {},
  checking = false,
  onConnect,
  onRetry,
  readOnly = false,
}: ConnectCardViewProps) {
  const heading = useHeading(rows, readOnly);
  if (isSettled(rows)) {
    return (
      <CompactLine
        text={heading}
        before={
          <span className="flex shrink-0 items-center -space-x-1.5">
            {rows.slice(0, MAX_LINE_LOGOS).map((row) => (
              <span
                key={row.slug}
                data-slot="connect-app"
                data-toolkit={row.slug}
                data-status={row.status}
                className="flex rounded-md ring-2 ring-surface"
              >
                <ConnectionLogo
                  name={row.name}
                  logoUrl={row.logoUrl}
                  size="xs"
                />
              </span>
            ))}
          </span>
        }
        after={
          <CheckIcon
            aria-hidden
            className="size-4 shrink-0 text-success-soft-foreground"
          />
        }
      />
    );
  }
  return (
    <CardShell heading={heading}>
      {rows.map((row) => (
        <Row
          key={row.slug}
          row={row}
          attempt={attempts[row.slug] ?? IDLE}
          checking={checking}
          onConnect={() => onConnect?.(row.slug)}
          onRetry={() => onRetry?.()}
          readOnly={readOnly}
        />
      ))}
    </CardShell>
  );
}

/** While the tool runs: one quiet line naming what is being checked. */
export function ConnectCardPending({
  toolkits,
}: {
  /** The requested slugs so far (the input may still stream). */
  toolkits: readonly string[];
}) {
  const t = useTranslations("chat.connect.heading");
  const names = [...new Set(toolkits)].map(toolkitDisplayName);
  const only = names.length === 1 ? names[0] : undefined;
  return (
    <CompactLine
      text={only ? t("checking", { app: only }) : t("checkingYours")}
      busy
      before={<Spinner size="sm" className="mx-0.5 shrink-0" />}
    />
  );
}

function toolkitsOf(input: unknown): string[] {
  const toolkits = (input as Partial<ComposioManageConnectionsInput> | null)
    ?.toolkits;
  return Array.isArray(toolkits)
    ? toolkits.filter(
        (slug): slug is string => typeof slug === "string" && slug !== "",
      )
    : [];
}

function outputOf(output: unknown): ManageConnectionsOutput | null {
  const connections = (output as ManageConnectionsOutput | null)?.connections;
  return Array.isArray(connections)
    ? (output as ManageConnectionsOutput)
    : null;
}

/** The apps of a message's Connect cards, with today's status of each. */
export interface MessageConnections {
  /** Every app the cards hold, once each (see `mergedConnections`). */
  connections: ManageConnectionsOutput["connections"];
  live: LiveConnections;
}

/**
 * Today's status for all of a message's Connect cards, read once: every
 * card and the answer's "Continue" show the same thing. Reads nothing for
 * a message without a card, or for someone else's chat (`enabled`).
 */
export function useMessageConnections(
  parts: readonly { type: string }[],
  { enabled }: { enabled: boolean },
): MessageConnections {
  const connections = mergedConnections(
    parts.flatMap((part) => {
      if (part.type !== `tool-${MANAGE_CONNECTIONS_TOOL}`) {
        return [];
      }
      const { state, output } = part as Partial<ToolPartData>;
      const answered = state === "output-available" ? outputOf(output) : null;
      return answered ? [answered.connections] : [];
    }),
  );
  const live = useLiveConnections(
    connections.map((connection) => connection.toolkit),
    { enabled },
  );
  return { connections, live };
}

/**
 * "Continue" at the end of an answer whose Connect cards asked for apps
 * that are all connected now: one button for all of them, which sends a
 * short message as the user. Nothing while an app is still missing, once
 * the conversation moved on, or where nothing can be sent.
 */
export function ConnectContinue({
  connections,
  statuses,
  canContinue,
  onContinue,
}: {
  connections: ManageConnectionsOutput["connections"];
  statuses: LiveStatuses | null;
  /** The conversation may continue from this message (see `chat-message`). */
  canContinue: boolean;
  onContinue?: (text: string) => void;
}) {
  const t = useTranslations("chat.connect");
  const locale = useLocale();
  const apps = continuedApps(
    connections,
    rowsOf(connections, statuses),
    canContinue,
  );
  if (!(apps && onContinue)) {
    return null;
  }
  // Sent as the user's own message, so in the user's language.
  const text = t("continueMessage", { apps: listOf(apps, locale) });
  return <ContinueButton title={text} onClick={() => onContinue(text)} />;
}

/** Presentational: the storyboard renders it next to the card. */
export function ContinueButton({
  title,
  onClick,
}: {
  /** The message the click sends. */
  title: string;
  onClick: () => void;
}) {
  const t = useTranslations("common.actions");
  return (
    <div
      data-slot="connect-continue"
      className="flex transition-[opacity,translate] duration-200 ease-out starting:translate-y-1 starting:opacity-0 motion-reduce:transition-none"
    >
      <Button size="sm" title={title} onClick={onClick}>
        {t("continue")}
        <ArrowRightIcon aria-hidden />
      </Button>
    </div>
  );
}

export function ConnectCard({
  part,
  streaming,
  live,
  readOnly = false,
}: {
  part: ToolPartData;
  /** The message is being written (a call without output may still get one). */
  streaming: boolean;
  /**
   * Today's status of the message's apps (`useMessageConnections`). Never
   * read for someone else's chat: `/api/connections/status` answers for
   * the reader, so that view shows the stored snapshot only.
   */
  live: LiveConnections;
  /** Someone else reads this chat: the stored snapshot only. */
  readOnly?: boolean;
}) {
  const output =
    part.state === "output-available" ? outputOf(part.output) : null;
  const [attempts, setAttempts] = useState<Attempts>({});
  const t = useTranslations("chat.connect");
  const locale = useLocale();
  // A sign-in flow ended in another tab (connected, refused or failed):
  // its link is spent, so the row offers Connect again.
  useEffect(() => {
    if (readOnly) {
      return;
    }
    return listenForConnectionChanges(({ toolkit }) =>
      setAttempts((current) => {
        if (!(toolkit in current)) {
          return current;
        }
        const { [toolkit]: _ended, ...rest } = current;
        return rest;
      }),
    );
  }, [readOnly]);

  // A failure says so in its label alone: the step's error text is the
  // model's English sentence, never shown.
  if (part.state === "output-error" || part.state === "output-denied") {
    return <ToolPart part={{ ...part, errorText: undefined }} />;
  }
  if (!output) {
    // Stopped or cut off before the tool answered: nothing to connect from.
    return streaming ? (
      <ConnectCardPending toolkits={toolkitsOf(part.input)} />
    ) : (
      <ToolPart
        part={{ ...part, state: "output-error", errorText: undefined }}
      />
    );
  }

  if (readOnly) {
    return <ConnectCardView rows={rowsOf(output.connections, null)} readOnly />;
  }

  const rows = rowsOf(output.connections, live.statuses);

  function connect(slug: string) {
    // Synchronously in the click: the tab opens before the first await.
    const pending = openConnectTab(slug, {
      lang: locale,
      title: t("tab.title"),
      body: t("tab.body"),
    });
    setAttempts((current) => ({ ...current, [slug]: { kind: "opening" } }));
    pending
      .then((attempt) =>
        setAttempts((current) => ({ ...current, [slug]: attempt })),
      )
      .catch(() =>
        setAttempts((current) => ({
          ...current,
          [slug]: { kind: "error", reason: "generic" },
        })),
      );
  }

  return (
    <ConnectCardView
      rows={rows}
      attempts={attempts}
      checking={live.checking}
      onConnect={connect}
      onRetry={live.refresh}
    />
  );
}
