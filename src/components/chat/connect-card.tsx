"use client";

import { cn } from "cn";
import {
  ArrowRightIcon,
  ArrowUpRightIcon,
  CheckIcon,
  PlugIcon,
  PlusIcon,
  RotateCcwIcon,
  XIcon,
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
  MANAGE_CONNECTIONS_TOOL,
  mergedConnections,
  rowsOf,
} from "./connect-card-state";
import { type ConnectAttempt, openConnectTab } from "./open-connect-tab";
import { ToolPart, type ToolPartData } from "./tool-part";
import { listOf, toolkitDisplayName, useToolWords } from "./tool-presentation";
import { ToolRow, WaitingLine } from "./tool-row";
import { TrayHeader, TrayMark } from "./tray-parts";
import {
  type LiveConnections,
  useLiveConnections,
} from "./use-live-connections";

/*
 * `COMPOSIO_MANAGE_CONNECTIONS`: the apps the assistant needs.
 *
 * - On the chat's latest answer, apps still to connect wait in the
 *   composer's tray (`ConnectTray`, `chat-tray.tsx`): a row per app (logo,
 *   name, state, action) when two or more need the user, one line with one
 *   button when only one does. The message shows one waiting line, which
 *   brings the tray back once the user put it away (`onReopen`).
 * - Everywhere else it is one row like every other step: what the call
 *   found ("Gmail is connected", "Connect Slack"), opening onto the apps.
 * - The stored output is a snapshot from when the model called the tool;
 *   rows show today's status (`useLiveConnections`), so they say
 *   "connected" in place once the user has connected, here or anywhere.
 * - Connect opens the provider's sign-in page in a new tab
 *   (`openConnectTab`); a blocked tab gets a plain link instead, a failure
 *   a calm sentence and the button again.
 * - Once every app the model asked for is connected, on the chat's latest
 *   finished answer, the tray offers "Continue", which sends a short
 *   message for the user through the chat's normal send path. Never sent
 *   automatically. One button speaks for every app the answer asked for.
 * - The message reads today's status once for all its calls
 *   (`useMessageConnections`); the latest answer shares the tray's.
 *
 * No link is ever in the message or the page until the user asks for one.
 *
 * Read by someone else (`readOnly`, an admin's audited view, a share): the
 * stored snapshot in words, nothing else. No live status (it would be the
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

export interface ConnectCardViewProps {
  rows: readonly ConnectRow[];
  attempts?: Attempts;
  /** A status read is in flight (the Retry spinner). */
  checking?: boolean;
  onConnect?: (slug: string) => void;
  onRetry?: () => void;
  /** Put the tray away (the message's waiting line brings it back). */
  onDismiss?: () => void;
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

/** The heading in words (see `headingOf`). */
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

/** The apps of a row that opens, each with its state in words. */
function AppList({
  rows,
  readOnly,
}: {
  rows: readonly ConnectRow[];
  readOnly: boolean;
}) {
  const t = useTranslations("chat.connect");
  return (
    <ul className="flex min-w-0 flex-col gap-2">
      {rows.map((row) => (
        <li
          key={row.slug}
          data-slot="connect-app"
          data-toolkit={row.slug}
          data-status={row.status}
          className="flex min-w-0 items-center gap-2"
        >
          <ConnectionLogo name={row.name} logoUrl={row.logoUrl} size="xs" />
          <span className="min-w-0 truncate text-foreground">{row.name}</span>
          <span className="min-w-0 truncate text-xs">
            {readOnly ? <ReadOnlyLine row={row} /> : statusLine(row, IDLE, t)}
          </span>
        </li>
      ))}
    </ul>
  );
}

/** Put the tray away: a quiet icon at the end of its header. */
function DismissButton({ onDismiss }: { onDismiss: () => void }) {
  const t = useTranslations("chat.connect");
  return (
    <Button
      size="icon-sm"
      variant="ghost"
      aria-label={t("dismiss")}
      className="text-muted-foreground"
      onClick={onDismiss}
    >
      <XIcon aria-hidden />
    </Button>
  );
}

/**
 * Presentational: the storyboard renders every state from fixtures. Apps
 * still to connect are the tray's view: one line with one button for a
 * single app, else a row per app. Anything settled, or read by someone
 * else, is a row of the answer.
 */
export function ConnectCardView({
  rows,
  attempts = {},
  checking = false,
  onConnect,
  onRetry,
  onDismiss,
  readOnly = false,
}: ConnectCardViewProps) {
  const t = useTranslations("chat.connect");
  const heading = useHeading(rows, readOnly);
  if (readOnly || isSettled(rows)) {
    return (
      <ToolRow
        slot="connect-card"
        tool={MANAGE_CONNECTIONS_TOOL}
        state="done"
        label={heading}
      >
        <AppList rows={rows} readOnly={readOnly} />
      </ToolRow>
    );
  }
  const open = rows.filter(
    (row) => row.status !== "connected" && row.status !== "ready",
  );
  const [only] = open;
  const dismiss = onDismiss ? <DismissButton onDismiss={onDismiss} /> : null;
  if (open.length === 1 && only) {
    const attempt = attempts[only.slug] ?? IDLE;
    const line =
      attempt.kind === "idle" && only.status === "needs-connection"
        ? null
        : statusLine(only, attempt, t);
    return (
      <section
        data-slot="connect-card"
        data-tool={MANAGE_CONNECTIONS_TOOL}
        data-compact=""
        aria-label={heading}
        className="flex min-w-0 flex-col"
      >
        <TrayHeader
          mark={
            <span
              data-slot="connect-app"
              data-toolkit={only.slug}
              data-status={only.status}
              className="flex shrink-0"
            >
              <ConnectionLogo
                name={only.name}
                logoUrl={only.logoUrl}
                size="xs"
              />
            </span>
          }
          title={heading}
          actions={
            <>
              <RowAction
                row={only}
                attempt={attempt}
                checking={checking}
                onConnect={() => onConnect?.(only.slug)}
                onRetry={() => onRetry?.()}
              />
              {dismiss}
            </>
          }
        />
        {line ? (
          <p
            className={cn(
              "px-3 pb-2 text-xs text-pretty wrap-break-word sm:ps-11",
              attempt.kind === "error" || attempt.kind === "not-connectable"
                ? "text-danger-soft-foreground"
                : "text-muted-foreground",
            )}
          >
            {line}
          </p>
        ) : null}
      </section>
    );
  }
  return (
    <section
      data-slot="connect-card"
      data-tool={MANAGE_CONNECTIONS_TOOL}
      aria-label={heading}
      className="flex min-w-0 flex-col"
    >
      <TrayHeader
        mark={
          <TrayMark>
            <PlugIcon />
          </TrayMark>
        }
        title={heading}
        actions={dismiss}
      />
      <ul className="mx-0.5 mb-0.5 flex max-h-[40dvh] flex-col divide-y divide-separator overflow-y-auto rounded-2xl bg-surface shadow-surface">
        {rows.map((row) => (
          <Row
            key={row.slug}
            row={row}
            attempt={attempts[row.slug] ?? IDLE}
            checking={checking}
            onConnect={() => onConnect?.(row.slug)}
            onRetry={() => onRetry?.()}
          />
        ))}
      </ul>
    </section>
  );
}

/** While the tool runs: one row naming what is being checked. */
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
    <ToolRow
      slot="connect-card"
      tool={MANAGE_CONNECTIONS_TOOL}
      state="running"
      live
      label={only ? t("checking", { app: only }) : t("checkingYours")}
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

/** The apps of a message's Connect calls, with today's status of each. */
export interface MessageConnections {
  /** Every app the calls hold, once each (see `mergedConnections`). */
  connections: ManageConnectionsOutput["connections"];
  live: LiveConnections;
}

/**
 * Today's status for all of a message's Connect calls, read once: every
 * row, the tray and "Continue" show the same thing. Reads nothing for a
 * message without a call, or for someone else's chat (`enabled`).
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

/** Whether the tray has anything for these apps: one to connect, or Continue. */
export function connectTrayShows(
  { connections, live }: MessageConnections,
  canContinue: boolean,
): boolean {
  const rows = rowsOf(connections, live.statuses);
  return (
    (rows.length > 0 && !isSettled(rows)) ||
    continuedApps(connections, rows, canContinue) !== null
  );
}

/** Presentational: "Continue" once every app asked for is connected. */
function ContinueButton({
  title,
  onClick,
}: {
  /** The message the click sends. */
  title: string;
  onClick: () => void;
}) {
  const t = useTranslations("common.actions");
  return (
    <Button
      size="sm"
      data-slot="connect-continue"
      title={title}
      onClick={onClick}
    >
      {t("continue")}
      <ArrowRightIcon aria-hidden />
    </Button>
  );
}

/**
 * A copy of `record` without `key`. Outside the hook: the React Compiler
 * cannot compile a computed key in a destructuring pattern yet.
 */
function withoutKey<T>(record: Record<string, T>, key: string) {
  const { [key]: _removed, ...rest } = record;
  return rest;
}

/**
 * Connect attempts in this tab, per app. A sign-in flow that ended in
 * another tab (connected, refused or failed) spends its link, so the row
 * offers Connect again.
 */
function useConnectAttempts() {
  const [attempts, setAttempts] = useState<Attempts>({});
  const t = useTranslations("chat.connect");
  const locale = useLocale();
  useEffect(
    () =>
      listenForConnectionChanges(({ toolkit }) =>
        setAttempts((current) => {
          if (!(toolkit in current)) {
            return current;
          }
          return withoutKey(current, toolkit);
        }),
      ),
    [],
  );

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
  return { attempts, connect };
}

/**
 * The composer's tray for the latest answer's apps: what is left to
 * connect, then "Continue" once every app asked for is connected.
 */
export function ConnectTray({
  connections,
  live,
  canContinue,
  onContinue,
  onDismiss,
}: MessageConnections & {
  /** The conversation may continue from this answer. */
  canContinue: boolean;
  onContinue: (text: string) => void;
  onDismiss: () => void;
}) {
  const t = useTranslations("chat.connect");
  const tHeading = useTranslations("chat.connect.heading");
  const locale = useLocale();
  const { attempts, connect } = useConnectAttempts();
  const rows = rowsOf(connections, live.statuses);
  const apps = continuedApps(connections, rows, canContinue);
  if (apps) {
    const names = listOf(apps, locale);
    // Sent as the user's own message, so in the user's language.
    const text = t("continueMessage", { apps: names });
    return (
      <section
        data-slot="connect-card"
        data-tool={MANAGE_CONNECTIONS_TOOL}
        className="flex min-w-0 flex-col"
      >
        <TrayHeader
          mark={
            <TrayMark className="text-success-soft-foreground">
              <CheckIcon />
            </TrayMark>
          }
          title={tHeading("connected", { apps: names, count: apps.length })}
          actions={
            <ContinueButton title={text} onClick={() => onContinue(text)} />
          }
        />
      </section>
    );
  }
  if (rows.length === 0 || isSettled(rows)) {
    return null;
  }
  return (
    <ConnectCardView
      rows={rows}
      attempts={attempts}
      checking={live.checking}
      onConnect={connect}
      onRetry={live.refresh}
      onDismiss={onDismiss}
    />
  );
}

/** The call in the message (see the top of the file). */
export function ConnectCard({
  part,
  streaming,
  live,
  readOnly = false,
  trayed = false,
  onReopen,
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
  /** Its apps wait in the composer's tray (the latest answer). */
  trayed?: boolean;
  /** Bring the tray back after the user put it away. */
  onReopen?: () => void;
}) {
  const output =
    part.state === "output-available" ? outputOf(part.output) : null;
  const words = useToolWords();
  const locale = useLocale();
  const rows = output
    ? rowsOf(output.connections, readOnly ? null : live.statuses)
    : [];
  const heading = useHeading(rows, readOnly);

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
  if (trayed && !readOnly && rows.length > 0 && !isSettled(rows)) {
    const waiting = rows.filter((row) => row.status === "needs-connection");
    return (
      <WaitingLine
        tool={MANAGE_CONNECTIONS_TOOL}
        onClick={onReopen}
        label={
          waiting.length > 0
            ? words.t("connectionNeeded", {
                count: waiting.length,
                apps: listOf(
                  waiting.map((row) => row.name),
                  locale,
                ),
              })
            : heading
        }
      />
    );
  }
  return (
    <ToolRow
      slot="connect-card"
      tool={MANAGE_CONNECTIONS_TOOL}
      state="done"
      label={heading}
    >
      <AppList rows={rows} readOnly={readOnly} />
    </ToolRow>
  );
}
