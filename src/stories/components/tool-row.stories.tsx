import { ClockIcon, GlobeIcon, SearchIcon } from "lucide-react";
import { useTranslations } from "next-intl";
import {
  ActivityBlock,
  type ActivityItem,
} from "@/components/chat/activity-block";
import { ReasoningTimesProvider } from "@/components/chat/message-parts";
import type { ToolPartData } from "@/components/chat/tool-part";
import { ToolRow, ToolRowStep, WaitingLine } from "@/components/chat/tool-row";
import type { StoryFile } from "@/components/storyboard/types";

/*
 * The rows of an answer: every reasoning run, tool call and answered
 * request is the same muted row, where it happened. `ActivityBlock` is one
 * run of reasoning and background calls between two pieces of text;
 * `ToolRow`, `ToolRowStep` and `WaitingLine` are its pieces. Words come
 * from the app's messages.
 */

const TIMES = { times: new Map(), measuring: () => false };

function reasoning(
  key: string,
  text: string,
  recordedMs: number | null = 2400,
  streaming = false,
): ActivityItem {
  return { kind: "reasoning", key, text, streaming, recordedMs };
}

function tool(part: ToolPartData): ActivityItem {
  return { kind: "tool", key: part.toolCallId, part };
}

const RESULTS = [
  {
    title: "Durable execution, explained",
    url: "https://useworkflow.dev/docs/foundations/workflows-and-steps",
    site: "Workflow DevKit",
    snippet: "A durable workflow records the result of every step.",
  },
  {
    title: "Postgres as a job queue: what to watch for",
    url: "https://www.postgresql.org/docs/current/sql-select.html",
    site: "PostgreSQL Docs",
    snippet: "SKIP LOCKED makes Postgres a dependable queue.",
  },
  {
    title:
      "An extraordinarily long article title that keeps going well past any reasonable length to see whether the row truncates it",
    url: "https://developer.mozilla.org/en-US/docs/Web/API/Streams_API",
    site: "developer.mozilla.org",
    snippet: "Write every chunk to storage before it reaches the client.",
  },
];

const TIME_DONE: ToolPartData = {
  type: "tool-getCurrentTime",
  toolCallId: "call-time",
  state: "output-available",
  input: { timeZone: "Asia/Tokyo" },
  output: {
    timeZone: "Asia/Tokyo",
    iso: "2026-12-14T15:30:00.000Z",
    local: "Tuesday, 15 December 2026, 00:30",
    utcOffset: "GMT+09:00",
  },
};

const TIME_RUNNING: ToolPartData = {
  type: "tool-getCurrentTime",
  toolCallId: "call-time-running",
  state: "input-available",
  input: { timeZone: "Asia/Tokyo" },
};

const SEARCH_DONE: ToolPartData = {
  type: "tool-searchWeb",
  toolCallId: "call-search",
  state: "output-available",
  input: { query: "durable workflow crash recovery" },
  output: { query: "durable workflow crash recovery", results: RESULTS },
};

const SEARCH_EMPTY: ToolPartData = {
  type: "tool-searchWeb",
  toolCallId: "call-search-empty",
  state: "output-available",
  input: { query: "postgres job queue skip locked" },
  output: { query: "postgres job queue skip locked", results: [] },
};

const SEARCH_RUNNING: ToolPartData = {
  type: "tool-searchWeb",
  toolCallId: "call-search-running",
  state: "input-available",
  input: { query: "durable workflow crash recovery" },
};

const READ_DONE: ToolPartData = {
  type: "tool-readWebPage",
  toolCallId: "call-read",
  state: "output-available",
  input: {
    url: "https://useworkflow.dev/docs/foundations/workflows-and-steps",
  },
  output: {
    url: "https://useworkflow.dev/docs/foundations/workflows-and-steps",
    title: "Durable execution, explained",
    site: "useworkflow.dev",
    description: "How workflows record each step and replay after a crash.",
    text: "# Durable execution, explained\n\n…",
    truncated: false,
  },
};

const READ_FAILED: ToolPartData = {
  type: "tool-readWebPage",
  toolCallId: "call-read-failed",
  state: "output-error",
  input: { url: "https://example.com/gone" },
  errorText: "The page answered 404.",
};

const MEMORY_SAVE: ToolPartData = {
  type: "tool-saveMemory",
  toolCallId: "call-memory",
  state: "output-available",
  input: { content: "Prefers short answers with bullet points." },
  output: { saved: true, id: "k3f9a2", replaced: false },
};

function Rows({ children }: { children: React.ReactNode }) {
  return (
    <ReasoningTimesProvider times={TIMES}>
      <div className="mx-auto flex w-full max-w-3xl flex-col gap-1">
        {children}
      </div>
    </ReasoningTimesProvider>
  );
}

/** The pieces on their own, worded from the app's messages. */
function Pieces() {
  const t = useTranslations("chat.tools");
  const tApprovals = useTranslations("chat.approvals");
  const tQuestions = useTranslations("chat.questions");
  return (
    <Rows>
      <ToolRow label={t("time", { state: "done" })} detail="00:30" />
      <ToolRow label={t("time", { state: "running" })} live />
      <ToolRow label={t("readPage", { state: "error" })} failed />
      <ToolRow label={t("usedTools", { count: 2 })}>
        <ToolRowStep
          icon={<ClockIcon />}
          label={t("timeIn", { state: "done", place: "Tokyo" })}
          detail="00:30"
          state="done"
        />
        <ToolRowStep
          icon={<SearchIcon />}
          label={t("searchFor", {
            state: "done",
            query: "durable workflow crash recovery",
          })}
          detail={t("searchResults", { count: 3 })}
          state="done"
        >
          <p className="text-sm text-muted-foreground">useworkflow.dev</p>
        </ToolRowStep>
        <ToolRowStep
          icon={<GlobeIcon />}
          label={t("readSite", { state: "error", site: "example.com" })}
          state="error"
        />
        <ToolRowStep
          icon={<GlobeIcon />}
          label={t("readSite", { state: "running", site: "useworkflow.dev" })}
          state="running"
          live
        />
      </ToolRow>
      <WaitingLine label={tApprovals("waiting")} />
      <WaitingLine label={tQuestions("waiting")} onClick={() => undefined} />
    </Rows>
  );
}

export const stories: StoryFile = {
  description: "One muted row per step of an answer, where it happened.",
  layout: "padded",
  stories: [
    {
      name: "Pieces",
      description:
        "A still row, a live one, a failed one, a row with steps, and waiting lines (the second one brings its tray back).",
      render: () => <Pieces />,
    },
    {
      name: "Only thinking",
      render: () => (
        <Rows>
          <ActivityBlock
            items={[
              reasoning(
                "r1",
                "The user wants a short summary, so I should lead with the conclusion.",
              ),
            ]}
            active={false}
          />
          <ActivityBlock
            items={[reasoning("r2", "No recorded time yet.", null)]}
            active={false}
          />
        </Rows>
      ),
    },
    {
      name: "One tool",
      render: () => (
        <Rows>
          <ActivityBlock items={[tool(TIME_DONE)]} active={false} />
          <ActivityBlock items={[tool(MEMORY_SAVE)]} active={false} />
        </Rows>
      ),
    },
    {
      name: "Web searches",
      description: "Searches and a page read are one row.",
      render: () => (
        <Rows>
          <ActivityBlock
            items={[tool(SEARCH_DONE), tool(SEARCH_EMPTY), tool(READ_DONE)]}
            active={false}
          />
        </Rows>
      ),
    },
    {
      name: "A mix",
      render: () => (
        <Rows>
          <ActivityBlock
            items={[
              reasoning(
                "r3",
                "I should check the time there before searching.",
              ),
              tool(TIME_DONE),
              tool(SEARCH_DONE),
              tool(MEMORY_SAVE),
            ]}
            active={false}
          />
        </Rows>
      ),
    },
    {
      name: "Running",
      description: "The row names the step running now.",
      render: () => (
        <Rows>
          <ActivityBlock
            items={[reasoning("r4", "Let me think about this.", null, true)]}
            active
          />
          <ActivityBlock
            items={[reasoning("r5", "Checking Tokyo."), tool(TIME_RUNNING)]}
            active
          />
          <ActivityBlock
            items={[tool(SEARCH_DONE), tool(SEARCH_RUNNING)]}
            active
          />
        </Rows>
      ),
    },
    {
      name: "Failed step",
      render: () => (
        <Rows>
          <ActivityBlock items={[tool(READ_FAILED)]} active={false} />
          <ActivityBlock
            items={[tool(SEARCH_DONE), tool(READ_FAILED)]}
            active={false}
          />
        </Rows>
      ),
    },
    {
      name: "Search results",
      description: "A search opens onto the pages it found.",
      render: () => (
        <Rows>
          <ActivityBlock items={[tool(SEARCH_DONE)]} active={false} />
          <ActivityBlock
            items={[
              reasoning("r6", "I should check current sources."),
              tool(SEARCH_DONE),
            ]}
            active={false}
          />
        </Rows>
      ),
    },
  ],
};
