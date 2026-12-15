import { useState } from "react";
import {
  ConnectCardPending,
  ConnectCardView,
  ContinueButton,
} from "@/components/chat/connect-card";
import type { ConnectRow } from "@/components/chat/connect-card-state";
import type { ConnectAttempt } from "@/components/chat/open-connect-tab";
import type { StoryFile } from "@/components/storyboard/types";
import { later } from "@/stories/pages/auth-story-helpers";

/*
 * The chat's Connect card (`COMPOSIO_MANAGE_CONNECTIONS`): one row per app
 * the assistant needs, with today's status. Connect here pretends to open
 * the sign-in tab and, a moment later, the app connects (the card hears it
 * from the callback tab in the app). "Continue" sits where it does in a
 * message: at the end of the answer, after its text. Logos are initials:
 * stories load nothing from the network.
 */

/** The answer's own words, between the card and "Continue". */
function Answer({ children }: { children: React.ReactNode }) {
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

/** Rows that connect a moment after Connect, like the real card hears it. */
function Interactive({
  initial,
  canContinue = true,
}: {
  initial: ConnectRow[];
  canContinue?: boolean;
}) {
  const [rows, setRows] = useState(initial);
  const [attempts, setAttempts] = useState<Record<string, ConnectAttempt>>({});
  const [sent, setSent] = useState<string | null>(null);
  const asked = initial.filter((row) => row.status === "needs-connection");
  const done =
    asked.length > 0 &&
    asked.every(
      (row) =>
        rows.find((current) => current.slug === row.slug)?.status ===
        "connected",
    );
  const text = done
    ? `I've connected ${asked.map((row) => row.name).join(" and ")}.`
    : null;
  return (
    <div className="flex w-full max-w-3xl flex-col gap-3">
      <ConnectCardView
        rows={rows}
        attempts={attempts}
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
      <Answer>
        Connect what I need with the card above, then I can carry on.
      </Answer>
      {canContinue && text && !sent ? (
        <ContinueButton title={text} onClick={() => setSent(text)} />
      ) : null}
      {sent ? (
        <p className="text-sm text-muted-foreground">Sent: “{sent}”</p>
      ) : null}
    </div>
  );
}

export const stories: StoryFile = {
  description:
    "The apps the assistant needs, offered right in the chat. Connect opens the sign-in page in a new tab. Once everything is connected the card shrinks to one line, and Continue at the end of the answer lets the assistant carry on.",
  layout: "padded",
  stories: [
    {
      name: "One app",
      description: "Connect, wait a moment, then Continue.",
      render: () => <Interactive initial={[DOCS]} />,
    },
    {
      name: "Every status",
      description:
        "Needs connecting, connected, no setup needed, not available (with the reason), couldn't check (Retry).",
      render: () => <Interactive initial={EVERY_STATUS} />,
    },
    {
      name: "Eight apps",
      render: () => <Interactive initial={EIGHT} />,
    },
    {
      name: "Worst case",
      description:
        "A very long name, a one-letter name, Cyrillic, CJK, Arabic, emoji and a long reason.",
      render: () => <Interactive initial={WORST_CASE} />,
    },
    {
      name: "Checking",
      description:
        "While the tool runs: one quiet line naming what is being checked.",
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
        <ConnectCardView
          rows={[DOCS]}
          attempts={{ googledocs: { kind: "opened" } }}
        />
      ),
    },
    {
      name: "Popup blocked",
      description:
        "The browser blocked the new tab: a plain link to the sign-in page, made only after Connect.",
      render: () => (
        <ConnectCardView
          rows={[DOCS]}
          attempts={{
            googledocs: {
              kind: "blocked",
              url: "/connections/mock-authorize?token=story",
            },
          }}
        />
      ),
    },
    {
      name: "Couldn't start",
      render: () => (
        <ConnectCardView
          rows={[DOCS, app("gmail", "Gmail", "needs-connection")]}
          attempts={{
            googledocs: { kind: "error", reason: "unavailable" },
            gmail: { kind: "not-connectable" },
          }}
        />
      ),
    },
    {
      name: "All connected",
      description:
        "A result, not a task: one line. Two apps, one, many, an app that needs no sign-in, a very long name.",
      render: () => (
        <div className="flex w-full max-w-xl flex-col items-start gap-3">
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
      name: "Continue",
      description:
        "On the chat's latest answer, once every app it asked for is connected: one button at the end of the answer, however many apps there were.",
      render: () => (
        <div className="flex w-full max-w-3xl flex-col gap-3">
          <ConnectCardView
            rows={[
              { ...DOCS, status: "connected" },
              app("gmail", "Gmail", "connected"),
              app("slack", "Slack", "connected"),
            ]}
          />
          <Answer>
            Google Docs, Gmail and Slack aren't connected yet. Connect them with
            the card above, then I'll send the summary.
          </Answer>
          <ContinueButton
            title="I've connected Google Docs, Gmail and Slack."
            onClick={() => undefined}
          />
        </div>
      ),
    },
    {
      name: "Conversation moved on",
      description: "An older message: today's status, no Continue.",
      render: () => <Interactive initial={[DOCS]} canContinue={false} />,
    },
    {
      name: "Read-only",
      description:
        "Someone else's chat (the audited view): what the user was asked, no actions.",
      render: () => <ConnectCardView rows={EVERY_STATUS} readOnly />,
    },
  ],
};
