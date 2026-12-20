import { type ReactNode, useState } from "react";
import {
  ConnectCardPending,
  ConnectCardView,
} from "@/components/chat/connect-card";
import type { ConnectRow } from "@/components/chat/connect-card-state";
import type { ConnectAttempt } from "@/components/chat/open-connect-tab";
import type { StoryFile } from "@/components/storyboard/types";
import { ConnectedTray, StoryComposer } from "@/stories/fixtures/tray-story";
import { later } from "@/stories/pages/auth-story-helpers";

/*
 * The chat's Connect call (`COMPOSIO_MANAGE_CONNECTIONS`). Apps still to
 * connect sit in the composer's tray: one line with one button for a
 * single app, a row per app for several. Connect here pretends to open the
 * sign-in tab and, a moment later, the app connects (the tray hears it
 * from the callback tab in the app). Once every app asked for is
 * connected, the tray offers Continue. Settled, or read by someone else,
 * the call is a row of the answer. Logos are initials: stories load
 * nothing from the network.
 */

/** The answer's own words, above the composer. */
function Answer({ children }: { children: ReactNode }) {
  return <p className="text-base text-pretty text-foreground">{children}</p>;
}

function app(
  slug: string,
  name: string,
  status: ConnectRow["status"],
): ConnectRow {
  return { slug, name, logoUrl: null, status };
}

const DOCS = app("googledocs", "Google Docs", "needs-connection");

const EVERY_STATUS: ConnectRow[] = [
  DOCS,
  app("gmail", "Gmail", "connected"),
  app("hackernews", "Hacker News", "ready"),
  app("salesforce", "Salesforce", "unavailable"),
  app("notion", "Notion", "failed"),
];

const EIGHT: ConnectRow[] = [
  app("gmail", "Gmail", "needs-connection"),
  app("googlecalendar", "Google Calendar", "needs-connection"),
  app("googledrive", "Google Drive", "connected"),
  app("slack", "Slack", "needs-connection"),
  app("notion", "Notion", "connected"),
  app("linear", "Linear", "needs-connection"),
  app("github", "GitHub", "connected"),
  app("hubspot", "HubSpot", "needs-connection"),
];

const WORST_CASE: ConnectRow[] = [
  app(
    "northwind",
    "Northwind Distributed Manufacturing Resource Planning Suite for Enterprises",
    "needs-connection",
  ),
  app("x", "X", "needs-connection"),
  app("yandex", "Яндекс Трекер — управление задачами", "connected"),
  app("feishu", "飞书多维表格与日历同步助手", "needs-connection"),
  app("arabic", "تقويم الفريق المشترك", "needs-connection"),
  app("emoji", "🚀 Launchpad 🚀", "connected"),
  app("legacy-erp", "Legacy ERP", "unavailable"),
];

const noop = () => undefined;

/** Rows that connect a moment after Connect, like the real tray hears it. */
function Interactive({
  initial,
  canContinue = true,
}: {
  initial: ConnectRow[];
  canContinue?: boolean;
}) {
  const [rows, setRows] = useState(initial);
  const [attempts, setAttempts] = useState<Record<string, ConnectAttempt>>({});
  const [dismissed, setDismissed] = useState(false);
  const [sent, setSent] = useState<string | null>(null);
  const asked = initial.filter((row) => row.status === "needs-connection");
  const done =
    asked.length > 0 &&
    asked.every(
      (row) =>
        rows.find((current) => current.slug === row.slug)?.status ===
        "connected",
    );
  let tray: ReactNode = null;
  if (dismissed || sent) {
    tray = null;
  } else if (done && canContinue) {
    tray = (
      <ConnectedTray
        rows={asked}
        onContinue={setSent}
        onDismiss={() => setDismissed(true)}
      />
    );
  } else if (!done) {
    tray = (
      <ConnectCardView
        rows={rows}
        attempts={attempts}
        onDismiss={() => setDismissed(true)}
        onConnect={(slug) => {
          setAttempts((current) => ({
            ...current,
            [slug]: { kind: "opening" },
          }));
          later(null, 500)
            .then(() => {
              setAttempts((current) => ({
                ...current,
                [slug]: { kind: "opened" },
              }));
              return later(null, 1500);
            })
            .then(() =>
              setRows((current) =>
                current.map((row) =>
                  row.slug === slug ? { ...row, status: "connected" } : row,
                ),
              ),
            );
        }}
        onRetry={() =>
          setRows((current) =>
            current.map((row) =>
              row.status === "failed"
                ? { ...row, status: "needs-connection" }
                : row,
            ),
          )
        }
      />
    );
  }
  return (
    <div className="flex w-full max-w-3xl flex-col gap-4">
      <Answer>Connect what I need, then I can carry on.</Answer>
      {done && !canContinue ? <ConnectCardView rows={rows} /> : null}
      {sent ? (
        <p className="text-sm text-muted-foreground">Sent: “{sent}”</p>
      ) : null}
      <StoryComposer tray={tray} />
    </div>
  );
}

/** One still state of the tray on the composer. */
function InTray({ children }: { children: ReactNode }) {
  return (
    <div className="flex w-full max-w-3xl flex-col gap-4">
      <StoryComposer tray={children} />
    </div>
  );
}

export const stories: StoryFile = {
  description:
    "The apps the assistant needs, on the composer. Connect opens the sign-in page in a new tab; once everything is connected, Continue lets the assistant carry on.",
  layout: "padded",
  stories: [
    {
      name: "One app",
      description: "One line, one button. Connect, wait a moment, Continue.",
      render: () => <Interactive initial={[DOCS]} />,
    },
    {
      name: "Several apps",
      description: "A row per app.",
      render: () => (
        <Interactive
          initial={[DOCS, app("slack", "Slack", "needs-connection")]}
        />
      ),
    },
    {
      name: "Every status",
      description:
        "Needs connecting, connected, no setup needed, not available, couldn't check (Retry).",
      render: () => <Interactive initial={EVERY_STATUS} />,
    },
    {
      name: "Eight apps",
      render: () => <Interactive initial={EIGHT} />,
    },
    {
      name: "Worst case",
      description:
        "A very long name, a one-letter name, Cyrillic, CJK, Arabic and emoji.",
      render: () => <Interactive initial={WORST_CASE} />,
    },
    {
      name: "Checking",
      description: "While the tool runs: one live row.",
      render: () => (
        <div className="flex w-full max-w-3xl flex-col gap-3">
          <ConnectCardPending toolkits={["googledocs"]} />
          <ConnectCardPending toolkits={["gmail", "slack", "notion"]} />
          <ConnectCardPending toolkits={[]} />
        </div>
      ),
    },
    {
      name: "Waiting in the other tab",
      render: () => (
        <InTray>
          <ConnectCardView
            rows={[DOCS]}
            attempts={{ googledocs: { kind: "opened" } }}
            onDismiss={noop}
          />
        </InTray>
      ),
    },
    {
      name: "Popup blocked",
      description:
        "The browser blocked the new tab: a plain link to the sign-in page, made only after Connect.",
      render: () => (
        <InTray>
          <ConnectCardView
            rows={[DOCS]}
            attempts={{
              googledocs: {
                kind: "blocked",
                url: "/connections/mock-authorize?token=story",
              },
            }}
            onDismiss={noop}
          />
        </InTray>
      ),
    },
    {
      name: "Couldn't start",
      render: () => (
        <InTray>
          <ConnectCardView
            rows={[DOCS, app("gmail", "Gmail", "needs-connection")]}
            attempts={{
              googledocs: { kind: "error", reason: "unavailable" },
              gmail: { kind: "not-connectable" },
            }}
            onDismiss={noop}
          />
        </InTray>
      ),
    },
    {
      name: "Continue",
      description:
        "Every app the latest answer asked for is connected: one button, however many apps there were.",
      render: () => (
        <div className="flex w-full max-w-3xl flex-col gap-4">
          <Answer>Connect Google Docs, then tell me when you're done.</Answer>
          <StoryComposer
            tray={
              <ConnectedTray
                rows={[
                  { ...DOCS, status: "connected" },
                  app("gmail", "Gmail", "connected"),
                  app("slack", "Slack", "connected"),
                ]}
              />
            }
          />
        </div>
      ),
    },
    {
      name: "Settled",
      description:
        "A result, not a task: a row of the answer. Two apps, one, many, an app that needs no sign-in, a very long name.",
      render: () => (
        <div className="flex w-full max-w-xl flex-col items-start gap-1">
          <ConnectCardView
            rows={[
              { ...DOCS, status: "connected" },
              app("googlesheets", "Google Sheets", "connected"),
            ]}
          />
          <ConnectCardView rows={[{ ...DOCS, status: "connected" }]} />
          <ConnectCardView
            rows={EIGHT.map((row) => ({ ...row, status: "connected" }))}
          />
          <ConnectCardView
            rows={[
              app("gmail", "Gmail", "connected"),
              app("hackernews", "Hacker News", "ready"),
            ]}
          />
          <ConnectCardView
            rows={WORST_CASE.slice(0, 1).map((row) => ({
              ...row,
              status: "connected",
            }))}
          />
        </div>
      ),
    },
    {
      name: "Conversation moved on",
      description: "An older message: once connected, a row and no Continue.",
      render: () => <Interactive initial={[DOCS]} canContinue={false} />,
    },
    {
      name: "Read-only",
      description:
        "Someone else's chat (the audited view): what the user was asked, no actions.",
      render: () => (
        <div className="flex w-full max-w-xl flex-col items-start gap-1">
          <ConnectCardView rows={EVERY_STATUS} readOnly />
          <ConnectCardView rows={[DOCS]} readOnly />
        </div>
      ),
    },
  ],
};
