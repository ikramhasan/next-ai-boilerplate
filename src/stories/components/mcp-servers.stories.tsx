import { ServerArguments } from "@/components/chat/server-arguments";
import { ServerRequestTray } from "@/components/chat/server-request";
import { ServerSignInTray } from "@/components/chat/server-sign-in-tray";
import { ComposerTrayFrame } from "@/components/chat/tray-parts";
import { ServerList } from "@/components/mcp/server-list";
import { ServerView } from "@/components/mcp/server-view";
import type { StoryFile } from "@/components/storyboard/types";
import type { RequestField, ServerRequest } from "@/lib/mcp/elicitation";
import type { McpServerDetail, McpServerSummary } from "@/lib/mcp/types";
import { later } from "@/stories/pages/auth-story-helpers";

/*
 * A user's own MCP servers: the list on the connections page, a server's
 * page in each state, and what a server asks in the composer's tray.
 * Nothing reaches a server; handlers resolve after a pause.
 */

const LONG = "Averyveryverylongservernamewithoutanyspacesatall-অনেকদীর্ঘনাম";
const REDIRECT = "https://app.example.com/api/mcp/callback";

const SUMMARY: McpServerSummary = {
  id: "0197a000-0000-7000-8000-000000000001",
  name: "Linear",
  host: "mcp.linear.app",
  enabled: true,
  status: "ready",
  problem: null,
  toolCount: 3,
};

const DETAIL: McpServerDetail = {
  ...SUMMARY,
  headerNames: ["X-API-Key"],
  authMode: "user",
  clientId: null,
  hasClientSecret: false,
  signedIn: true,
  completions: false,
  tools: [
    {
      name: "list_issues",
      title: "List issues",
      description: "Every issue of a team, newest first.",
      readOnlyHint: true,
      allowed: true,
      fingerprint: "1",
    },
    {
      name: "create_issue",
      title: "Create issue",
      description: "Open a new issue in a team.",
      readOnlyHint: false,
      allowed: false,
      fingerprint: "1",
    },
    {
      name: "x".repeat(120),
      title: null,
      description: "A description that goes on and on. ".repeat(20),
      readOnlyHint: true,
      allowed: false,
      fingerprint: "1",
    },
  ],
  prompts: [
    {
      name: "weekly_summary",
      title: "Weekly summary",
      description: "Sum up a team's week.",
      arguments: [{ name: "team", required: true }],
    },
  ],
};

const done = () => later(null);
const failed = () => later("That didn't work. Try again.");

function Page({
  server,
  signInFailed,
}: {
  server: McpServerDetail;
  signInFailed?: boolean;
}) {
  return (
    <div className="w-full max-w-2xl">
      <ServerView
        server={server}
        redirectUrl={REDIRECT}
        signInFailed={signInFailed}
        onEnabled={done}
        onAllow={done}
        onAllowAll={done}
        onChange={failed}
        onRefresh={done}
        onSignIn={failed}
        onSignOut={done}
        onRemove={done}
        onUsePrompt={failed}
        onSuggest={() => later(["design", "development"])}
      />
    </div>
  );
}

function List({ servers }: { servers: McpServerSummary[] }) {
  return (
    <div className="w-full max-w-3xl">
      <ServerList servers={servers} redirectUrl={REDIRECT} onAdd={failed} />
    </div>
  );
}

const field = (name: string, more: Partial<RequestField>): RequestField => ({
  name,
  label: name,
  required: false,
  type: "text",
  max: 100,
  ...more,
});

const FORM: ServerRequest = {
  key: "booking",
  kind: "form",
  message: "When should I book the table?",
  fields: [
    field("Guests", { type: "integer", required: true, min: 1, max: 12 }),
    field("Day", {
      type: "single",
      required: true,
      options: [
        { value: "fri", label: "Friday" },
        { value: "sat", label: "Saturday" },
      ],
    }),
    field("Email", { format: "email", description: "For the confirmation." }),
    field("By the window", { type: "boolean", initial: true }),
    field("Extras", {
      type: "multi",
      options: [
        { value: "cake", label: "Cake" },
        { value: "candles", label: "Candles" },
      ],
    }),
  ],
};

const page = (url: string): ServerRequest => ({
  key: "page",
  kind: "url",
  message: "Link your account first.",
  url,
});

function Tray({
  request,
  name = "Bistro",
}: {
  request: ServerRequest;
  name?: string;
}) {
  return (
    <div className="w-full max-w-2xl">
      <ComposerTrayFrame
        tray={
          <ServerRequestTray
            server={{ name, host: "mcp.bistro.example" }}
            request={request}
            onAnswer={failed}
          />
        }
      >
        <div className="h-14 rounded-2xl bg-surface shadow-surface" />
      </ComposerTrayFrame>
    </div>
  );
}

const noop = () => undefined;

/** Deep, long, and with characters nobody sees. */
const NESTED = {
  team: "Design",
  issues: [
    {
      title: "Weekly\u200b report",
      body: "Everything we said about the launch, word for word. ".repeat(20),
      labels: ["urgent", LONG],
    },
    { title: "অনেক বড় একটি শিরোনাম", auth: { token: "t0p-s3cret" } },
  ],
  notify: true,
  options: {},
};

export const stories: StoryFile = {
  description:
    "A user's own MCP servers: the list, a server's page, and what a server asks in the chat.",
  stories: [
    {
      name: "List",
      render: () => (
        <List
          servers={[
            SUMMARY,
            { ...SUMMARY, id: "2", name: "Notes", status: "needs-sign-in" },
            { ...SUMMARY, id: "3", name: "Old", status: "failed" },
            { ...SUMMARY, id: "4", name: LONG, enabled: false },
          ]}
        />
      ),
    },
    { name: "Empty list", render: () => <List servers={[]} /> },
    { name: "Ready", render: () => <Page server={DETAIL} /> },
    {
      name: "Every tool allowed",
      render: () => (
        <Page
          server={{
            ...DETAIL,
            tools: DETAIL.tools.map((tool) => ({ ...tool, allowed: true })),
          }}
        />
      ),
    },
    {
      name: "One tool",
      render: () => (
        <Page server={{ ...DETAIL, tools: DETAIL.tools.slice(0, 1) }} />
      ),
    },
    {
      name: "Sign in needed",
      render: () => (
        <Page
          server={{
            ...DETAIL,
            status: "needs-sign-in",
            tools: [],
            prompts: [],
          }}
        />
      ),
    },
    {
      name: "Sign-in failed",
      render: () => (
        <Page
          signInFailed
          server={{
            ...DETAIL,
            status: "needs-sign-in",
            tools: [],
            prompts: [],
          }}
        />
      ),
    },
    {
      name: "Not working",
      render: () => (
        <Page
          server={{
            ...DETAIL,
            name: LONG,
            host: `${"sub.".repeat(30)}example.com/mcp`,
            status: "failed",
            problem: "not-mcp",
          }}
        />
      ),
    },
    {
      name: "Everything a call sends",
      render: () => (
        <div className="flex w-full max-w-xl flex-col gap-8 text-sm">
          <ServerArguments value={{ city: "Dhaka", amount: 0.0004 }} />
          <ServerArguments value={NESTED} />
        </div>
      ),
    },
    { name: "Asks with a form", render: () => <Tray request={FORM} /> },
    {
      name: "Asks to open a page",
      render: () => (
        <Tray request={page("https://accounts.example.com/link")} />
      ),
    },
    {
      name: "Asks to open an odd page",
      render: () => (
        <Tray
          name={LONG}
          request={page(
            `https://xn--pypal-4ve.example/${"very-long-path/".repeat(12)}`,
          )}
        />
      ),
    },
    {
      name: "Sign in from a chat",
      render: () => (
        <div className="flex w-full max-w-2xl flex-col gap-4">
          {(["needs-sign-in", "ready"] as const).map((status) => (
            <ComposerTrayFrame
              key={status}
              tray={
                <ServerSignInTray
                  server={{ ...SUMMARY, status }}
                  onContinue={noop}
                  onDismiss={noop}
                />
              }
            >
              <div className="h-14 rounded-2xl bg-surface shadow-surface" />
            </ComposerTrayFrame>
          ))}
        </div>
      ),
    },
  ],
};
