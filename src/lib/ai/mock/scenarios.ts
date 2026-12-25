import { MOCK_WEB_RESULTS } from "./web-fixtures.ts";

/*
 * The mock model's scripts (AI_MOCK=true). Pure and deterministic, so tests
 * can import this file to know exactly what a turn streams and costs.
 *
 * Put a trigger anywhere in the user's message (case-insensitive) to get a
 * state on demand:
 *
 *   mock:long            a long multi-paragraph answer
 *   mock:markdown        headings, a list, a code block and a table
 *   mock:math            inline and display math (KaTeX) and a Mermaid
 *                        diagram
 *   mock:tool            calls getCurrentTime, then answers with the result
 *   mock:approval        asks to run sendNoteToSelf (needs approval), then
 *                        confirms or acknowledges the denial
 *   mock:permission      asks to go ahead with requestApproval (needs
 *                        approval), then goes ahead or drops it
 *   mock:question        asks two questions with askUser (a choice with
 *                        "Other", and a typed answer), then repeats the
 *                        answers back
 *   mock:search          searches the web, reads the first result, then
 *                        answers citing it (the web tools answer from
 *                        fixtures under AI_MOCK)
 *   mock:slow            a slow stream (~20 s), for stop and reload tests
 *                        (and a slow summary, ~20 s, for "Compact now")
 *   mock:realistic       a long answer at the pace of a real one (~20 s,
 *                        `REALISTIC_PACE`), for the load test
 *                        (perf/load/README.md)
 *   mock:endless         calls getCurrentTime on every step, never answers:
 *                        runs into MAX_STEPS_PER_RUN and is cut short
 *   mock:max-tokens      an answer cut off at max_tokens (finish "length")
 *   mock:stall           starts answering, then goes silent for good: ends
 *                        at RUN_TIMEOUTS.chunkMs (2 minutes)
 *   mock:rate-limit      fails with 429 rate_limit_error, retry-after 30 s
 *   mock:overloaded      fails with 529 overloaded_error
 *   mock:refusal         starts answering, then stops with a refusal
 *   mock:context-length  fails with 400 "prompt is too long"
 *   mock:spend-limit     fails with 400 "credit balance is too low"
 *   mock:network         fails as if the connection dropped
 *   mock:stream-error    streams some text, then an overloaded error event
 *   mock:fallback        answered by claude-sonnet-5-6 (a served-model swap)
 *   mock:compact         compacts the conversation before answering (the
 *                        server decides it like a real threshold), then
 *                        answers with the start of the summary it read, or
 *                        says it read none
 *
 * Connections (need COMPOSIO_MOCK=true, or a Composio key, for the tools to
 * be offered; one tool call per model call, by the number of tool results
 * since the user's message):
 *
 *   mock:connect           COMPOSIO_SEARCH_TOOLS (Google Docs), then
 *                          COMPOSIO_MANAGE_CONNECTIONS(["googledocs"]), then
 *                          asks the user to connect it (or says
 *                          it is connected already)
 *   mock:integration       search, then COMPOSIO_MULTI_EXECUTE_TOOL with one
 *                          write (GOOGLEDOCS_CREATE_DOCUMENT_MARKDOWN: asks
 *                          for approval in the `ask` mode), then answers or
 *                          acknowledges the denial
 *   mock:integration-read  search, then COMPOSIO_MULTI_EXECUTE_TOOL with one
 *                          read-only tool (GOOGLEDOCS_SEARCH_DOCUMENTS),
 *                          then answers
 *
 *   mock:image             COMPOSIO_REMOTE_WORKBENCH (asks for approval in
 *                          the `ask` mode), saveFile, then answers with the
 *                          chart inline
 *   mock:file              the same with a CSV file, shown as a download
 *
 * Memory (needs memory on for the user, the default; one tool call per
 * model call, like the connection scenarios):
 *
 *   mock:memory            saveMemory with a scripted sentence, then answers
 *   mock:forget            deleteMemory on the first id in the prompt's
 *                          <saved_memories> block, then answers (or says
 *                          there is nothing to forget)
 *   mock:recall            answers with the last <saved_memories> block the
 *                          prompt holds, in a code block (or says there is
 *                          none): proves the snapshot reached the model
 *   mock:remember-web      searches the web, then saveMemory in the same
 *                          run (asks for approval in the `ask` mode: the
 *                          conversation holds outside content), then answers
 *
 * The user's own MCP servers (need one switched on; `e2e/mcp-server.mts` has
 * these tools):
 *
 *   mock:server:<tool>     findServerTools for the tool, callServerTool on the
 *                          server that has it (asks for approval in the
 *                          `ask` mode unless the tool is allowed), then
 *                          answers with what came back
 *   mock:server:read       findServerTools, then readServerResource with the
 *                          first resource, then answers with its text
 *
 * With memory off (the tools not offered), memory, forget and
 * remember-web call no tool and say that memory is off.
 *
 * A <saved_memories> block in the prompt is never read for triggers.
 *
 * Without a trigger the answer is short, with a little reasoning, and lists
 * any attachments it received (name and byte count, proving the bytes were
 * loaded inside the model step).
 */

import type { ChatToolName } from "@/lib/ai/tools/schemas";

export const MOCK_SCENARIOS = [
  "long",
  "markdown",
  "math",
  "tool",
  "approval",
  "permission",
  "question",
  "search",
  "slow",
  "realistic",
  "endless",
  "max-tokens",
  "stall",
  "rate-limit",
  "overloaded",
  "refusal",
  "context-length",
  "spend-limit",
  "network",
  "stream-error",
  "fallback",
  "connect",
  // Before "integration": its trigger contains that one.
  "integration-read",
  "integration",
  "image",
  "file",
  "memory",
  "forget",
  "recall",
  "remember-web",
  "compact",
  "server",
] as const;

export type MockScenario = (typeof MOCK_SCENARIOS)[number] | "default";

export function detectScenario(text: string): MockScenario {
  const lower = text.toLowerCase();
  for (const scenario of MOCK_SCENARIOS) {
    if (lower.includes(`mock:${scenario}`)) {
      return scenario;
    }
  }
  return "default";
}

/** Errors the mock raises instead of answering. */
export type MockFailure =
  "rate-limit" | "overloaded" | "context-length" | "spend-limit" | "network";

export function failureOf(scenario: MockScenario): MockFailure | null {
  switch (scenario) {
    case "rate-limit":
    case "overloaded":
    case "context-length":
    case "spend-limit":
    case "network":
      return scenario;
    default:
      return null;
  }
}

/** What the mock knows about the prompt of one call. */
export interface MockPrompt {
  scenario: MockScenario;
  /** The call follows a tool result (second step of a tool loop). */
  afterTool: boolean;
  /** The tool result was a denied approval. */
  denied: boolean;
  /** Non-system messages in the prompt. */
  messageCount: number;
  /** Attachments in the last user message: name and byte count. */
  attachments: { filename: string; bytes: number; mediaType: string }[];
  /** The tool result's output text (after a tool call). */
  toolResult: string;
  /** The tool whose result ends the prompt (after a tool call). */
  toolName?: string;
  /**
   * Tool results since the last user message (steps of a tool loop).
   * Missing: none.
   */
  toolResults?: number;
  /** The last `<saved_memories>` block anywhere in the prompt. */
  memoryBlock?: string;
  /**
   * Whether the memory tools are offered (memory on for the user). Missing:
   * offered.
   */
  memoryTools?: boolean;
  /** The summary the prompt starts with, after a compaction. */
  summary?: string;
  /** `create_note` in `mock:server:create_note`. */
  serverTool?: string;
}

interface MockToolCall {
  toolName: ChatToolName;
  input: Record<string, unknown>;
}

/** One scripted model call. */
export interface MockScript {
  reasoning: string | null;
  /** Text, in the chunks it streams in. */
  chunks: string[];
  toolCall: MockToolCall | null;
  /** Delay between chunks, in milliseconds. */
  delayMs: number;
  /**
   * Set: the first chunk comes after this long and the others `delayMs`
   * apart by the clock, however slowly they are read, like a provider that
   * keeps sending. Missing: each delay starts when the reader asks for the
   * next chunk, so a slow server also slows the mock.
   */
  firstDelayMs?: number;
  finishReason: "stop" | "tool-calls" | "content-filter" | "length";
  rawFinishReason: string;
  /** Emit an error event after the text (stream-error). */
  streamError: boolean;
  /** Go silent after the text: no finish, and the stream stays open. */
  stall: boolean;
  /** The model that "served" the call (`null`: the requested one). */
  servedModelId: string | null;
}

const FAST_MS = 25;
const SLOW_MS = 300;

/**
 * `mock:realistic`: 1.5 s until the first chunk, then 16 chunks a second of
 * three or four words, about 68 tokens a second. An assumption about
 * how a large model answers, never compared with real Claude.
 */
const REALISTIC_PACE = { firstDelayMs: 1500, delayMs: 62.5 } as const;

/** Split text into stream chunks of a few words, keeping spaces and newlines. */
export function chunkText(text: string, wordsPerChunk = 3): string[] {
  const tokens = text.match(/\S+\s*/g) ?? [];
  const chunks: string[] = [];
  for (let index = 0; index < tokens.length; index += wordsPerChunk) {
    chunks.push(tokens.slice(index, index + wordsPerChunk).join(""));
  }
  return chunks;
}

const LONG_PARAGRAPHS = [
  "Durable streaming means the answer you are reading is not tied to this browser tab. Every chunk the model produces is written to Postgres first, and the page simply reads that log. Close the tab, reload, or lose the network, and the server keeps going; when you come back the page replays the log from the position it had reached.",
  "The work itself runs as a workflow. Each model call and each tool call is a step whose result is recorded once it completes. If the server process dies in the middle of a step, another process picks the run up after a short lock timeout, repeats the interrupted step, and continues from there, so the conversation never ends half-written.",
  "Because steps can run more than once, anything with a side effect is written to be idempotent. Sending an email, for example, first claims a row keyed by the tool call id, and a repeated step finds that row and returns the result recorded the first time instead of sending a second message.",
  "Usage is recorded at the same level of detail. Every provider call that finishes reports its input, cached and output tokens, the model that actually answered, and how long it took, and the cost is computed from the price that applied at that moment. Totals for a turn are sums of those rows, so a call is never counted twice.",
  "Attachments follow the same discipline from the other side. The conversation stored in the workflow keeps only a reference to each file; the bytes are loaded inside the model step, right before the request leaves for the provider, and they are identical on every call so the cached prompt prefix stays valid.",
  "Stopping is a message too. The stop button resumes a hook the run is waiting on, the run aborts the model call in flight, and the partial answer is saved exactly as far as it got, marked as stopped. The next turn sends that partial answer back to the model, minus anything that was cut off mid-thought.",
  "None of this needs extra infrastructure. The queue, the stream storage and the application data all live in the same Postgres database, which keeps the deployment to one container and one database while still surviving restarts.",
];

const MARKDOWN_ANSWER = `## Comparing the options

Here is a quick comparison of three ways to store chat history:

- **Postgres JSONB**: one row per message, parts stored as-is
- **Object storage**: cheap, but no queries
- **A document database**: flexible, one more service to run

| Option | Queries | Cost | Extra service |
| --- | --- | --- | --- |
| Postgres JSONB | Yes | Low | No |
| Object storage | No | Lowest | No |
| Document DB | Yes | Medium | Yes |

A minimal insert looks like this:

\`\`\`ts
await db.insert(message).values({
  id: crypto.randomUUID(),
  chatId,
  role: "user",
  parts: [{ type: "text", text: "Hello" }],
  status: "completed",
});
\`\`\`

> Postgres is usually the right default: it is already there.
`;

// Every math form the renderer accepts, a price that must stay text, and a
// diagram.
const MATH_ANSWER =
  String.raw`## Compound interest

Starting with $100 and a 5% rate, the balance after \(n\) years is \(A = P(1 + r)^n\).

The general formula, compounding \(k\) times a year:

$$
A = P\left(1 + \frac{r}{k}\right)^{kt}
$$

And continuously:

\[
A = P e^{rt}
\]

The flow:

` +
  "```mermaid\nflowchart LR\n  P[Principal] --> R{Rate}\n  R -->|yearly| Y[Balance]\n  R -->|continuous| C[Balance]\n```\n";

function base(overrides: Partial<MockScript>): MockScript {
  return {
    reasoning: "Let me think about how to answer this clearly.",
    chunks: [],
    toolCall: null,
    delayMs: FAST_MS,
    finishReason: "stop",
    rawFinishReason: "end_turn",
    streamError: false,
    stall: false,
    servedModelId: null,
    ...overrides,
  };
}

function defaultAnswer(prompt: MockPrompt): string {
  const files = prompt.attachments;
  const fileLine =
    files.length === 0
      ? ""
      : ` I received ${files.length} attachment${files.length === 1 ? "" : "s"}: ${files
          .map(
            (file) =>
              `${file.filename} (${file.mediaType}, ${file.bytes} bytes)`,
          )
          .join(", ")}.`;
  return `This is a reply from the mock model. It streams like Claude does, with reasoning first and then text.${fileLine} Add a trigger such as mock:tool or mock:markdown to your message to see other states.`;
}

function afterToolScript(prompt: MockPrompt): MockScript {
  if (prompt.denied) {
    return base({
      reasoning: null,
      chunks: chunkText(
        prompt.scenario === "permission"
          ? "Understood, I won't rewrite it."
          : "Understood, I did not send the note.",
      ),
    });
  }
  if (prompt.scenario === "permission") {
    return base({
      reasoning: null,
      chunks: chunkText("Thanks. Here is the rewritten draft."),
    });
  }
  if (prompt.scenario === "approval") {
    return base({
      reasoning: null,
      chunks: chunkText("Done. The note is on its way to your inbox."),
    });
  }
  if (prompt.scenario === "question") {
    return base({
      reasoning: null,
      chunks: chunkText(answersReply(prompt.toolResult)),
    });
  }
  if (prompt.scenario === "search") {
    return searchStep(prompt);
  }
  return base({
    reasoning: null,
    chunks: chunkText(timeReply(prompt.toolResult)),
  });
}

/** The questions `mock:question` asks. */
const MOCK_QUESTIONS = {
  questions: [
    {
      id: "audience",
      question: "Who is the page for?",
      description: "I'll pitch the wording at them.",
      type: "single",
      options: [
        { id: "developers", label: "Developers", description: "Code first" },
        { id: "designers", label: "Designers" },
        { id: "everyone", label: "Everyone" },
      ],
      allowOther: true,
    },
    {
      id: "deadline",
      question: "When do you need it?",
      type: "text",
    },
  ],
} as const;

/** The mock's reply to the answers (the tool output, as JSON). */
function answersReply(toolResult: string): string {
  let parsed: unknown;
  try {
    parsed = JSON.parse(toolResult);
  } catch {
    return "I could not read your answers.";
  }
  const answers =
    (parsed as { answers?: unknown[] } | null)?.answers ?? ([] as unknown[]);
  const lines = answers.map((raw) => {
    const answer = raw as {
      question?: string;
      status?: string;
      selected?: { label?: string }[];
      text?: string;
    };
    const picked = [
      ...(answer.selected ?? []).map((option) => option.label ?? ""),
      ...(answer.text ? [answer.text] : []),
    ].join(", ");
    return `- ${answer.question ?? "?"} ${answer.status === "skipped" ? "(skipped)" : picked}`;
  });
  return `Thanks. Here is what you told me:\n\n${lines.join("\n")}`;
}

/** The web search's steps: search, read the first result, answer. */
function searchStep(prompt: MockPrompt): MockScript {
  let parsed: { results?: { url?: unknown }[]; url?: unknown; title?: unknown };
  try {
    parsed = JSON.parse(prompt.toolResult) as typeof parsed;
  } catch {
    parsed = {};
  }
  if (prompt.toolName === "searchWeb") {
    const first = parsed.results?.[0]?.url;
    if (typeof first === "string") {
      return base({
        reasoning: "The first result looks most relevant; let me read it.",
        chunks: [],
        toolCall: { toolName: "readWebPage", input: { url: first } },
        finishReason: "tool-calls",
        rawFinishReason: "tool_use",
      });
    }
    return base({
      reasoning: null,
      chunks: chunkText("I couldn't find anything useful on the web."),
    });
  }
  const url = typeof parsed.url === "string" ? parsed.url : null;
  if (!url) {
    return base({
      reasoning: null,
      chunks: chunkText("I couldn't read that page."),
    });
  }
  const [, second] = MOCK_WEB_RESULTS;
  return base({
    reasoning: "I have enough to answer, with sources.",
    chunks: chunkText(
      `A durable workflow stores the result of every step, so after a crash it replays its history instead of starting over [Example Docs](${url}). Postgres can carry the queue for moderate volumes if transactions stay short [${second.site}](${second.url}).`,
    ),
  });
}

/** The time tool's result in words, as Claude would put it. */
function timeReply(toolResult: string): string {
  try {
    const { local, timeZone, userTimeZone } = JSON.parse(toolResult) as {
      local?: string;
      timeZone?: string;
      userTimeZone?: boolean;
    };
    if (local && timeZone) {
      return userTimeZone
        ? `It's ${local} where you are (${timeZone}).`
        : `It's ${local} in ${timeZone}. I don't know your time zone.`;
    }
  } catch {
    // Not JSON: fall through.
  }
  return "I could not read the time.";
}

// --- Connections --------------------------------------------------------------

const CONNECTION_SCENARIOS: ReadonlySet<MockScenario> = new Set([
  "connect",
  "integration",
  "integration-read",
]);

/** The search every connection scenario starts with. */
const MOCK_SEARCH = {
  queries: [{ use_case: "create a document in google docs" }],
  session: { generate_id: true },
};

/** The session id a search returned (the mock Composio says "mock"). */
function sessionIdOf(toolResult: string): string | undefined {
  try {
    const id = (JSON.parse(toolResult) as { session?: { id?: unknown } })
      .session?.id;
    return typeof id === "string" && id ? id : undefined;
  } catch {
    return undefined;
  }
}

/** Whether the manage-connections output reports every app connected. */
/** A multi-execute result that reports at least one failed tool. */
function anyFailed(toolResult: string): boolean {
  try {
    const count = (JSON.parse(toolResult) as { error_count?: unknown })
      .error_count;
    return typeof count === "number" && count > 0;
  } catch {
    return false;
  }
}

function allConnected(toolResult: string): boolean {
  try {
    const connections = (
      JSON.parse(toolResult) as { connections?: { status?: unknown }[] }
    ).connections;
    return (
      Array.isArray(connections) &&
      connections.length > 0 &&
      connections.every((connection) => connection.status === "connected")
    );
  } catch {
    return false;
  }
}

function toolStep(
  reasoning: string,
  text: string,
  toolCall: MockToolCall,
): MockScript {
  return base({
    reasoning,
    chunks: chunkText(text),
    toolCall,
    finishReason: "tool-calls",
    rawFinishReason: "tool_use",
  });
}

/** The second step: check the connection, or run the tool. */
function connectionAct(prompt: MockPrompt): MockScript {
  const sessionId = sessionIdOf(prompt.toolResult);
  const session = sessionId ? { session_id: sessionId } : {};
  if (prompt.scenario === "connect") {
    return toolStep(
      "Google Docs may not be connected yet; check the connection.",
      "Checking your Google Docs connection.",
      {
        toolName: "COMPOSIO_MANAGE_CONNECTIONS",
        input: { toolkits: ["googledocs"], ...session },
      },
    );
  }
  const write = prompt.scenario === "integration";
  const tool = write
    ? {
        tool_slug: "GOOGLEDOCS_CREATE_DOCUMENT_MARKDOWN",
        arguments: { title: "Meeting notes", markdown_text: "# Meeting notes" },
      }
    : {
        tool_slug: "GOOGLEDOCS_SEARCH_DOCUMENTS",
        arguments: { query: "meeting notes" },
      };
  return toolStep(
    write
      ? "I have the tool; create the document."
      : "I have the tool; search the documents.",
    write ? "Creating the document now." : "Searching your documents.",
    {
      toolName: "COMPOSIO_MULTI_EXECUTE_TOOL",
      input: {
        tools: [tool],
        thought: write
          ? "Create the meeting notes document."
          : "Find the meeting notes.",
        current_step: write ? "CREATING_DOCUMENT" : "SEARCHING_DOCUMENTS",
        ...session,
      },
    },
  );
}

/** The last step: the answer. */
function connectionAnswer(prompt: MockPrompt): string {
  if (prompt.scenario === "connect") {
    return allConnected(prompt.toolResult)
      ? "Google Docs is already connected, so I can go ahead."
      : "Connect Google Docs, then tell me when you're done.";
  }
  if (prompt.denied) {
    return "Understood, I did not create the document.";
  }
  // The answer follows the result: the call fails when Google Docs is not
  // connected, and the script must not claim otherwise.
  if (anyFailed(prompt.toolResult)) {
    return prompt.scenario === "integration"
      ? "I couldn't create the document: Google Docs isn't connected yet."
      : "I couldn't search your documents: Google Docs isn't connected yet.";
  }
  return prompt.scenario === "integration"
    ? "Done. I created the document in Google Docs."
    : "I searched your Google Docs for the meeting notes.";
}

/** One step of a connection scenario: search, then act, then answer. */
function connectionScript(prompt: MockPrompt): MockScript {
  const results = prompt.toolResults ?? 0;
  if (results === 0) {
    return toolStep(
      "The user wants something done in Google Docs; find the tools first.",
      "Let me find the right Google Docs tools.",
      { toolName: "COMPOSIO_SEARCH_TOOLS", input: MOCK_SEARCH },
    );
  }
  if (results === 1) {
    return connectionAct(prompt);
  }
  return base({ reasoning: null, chunks: chunkText(connectionAnswer(prompt)) });
}

// --- Files --------------------------------------------------------------------

/** Make a file in the sandbox, save it, then answer with it in the text. */
function fileScript(prompt: MockPrompt): MockScript {
  const image = prompt.scenario === "image";
  if (prompt.denied) {
    return base({
      reasoning: null,
      chunks: chunkText("Understood, I did not run the code."),
    });
  }
  switch (prompt.toolResults ?? 0) {
    case 0:
      return toolStep("Make it in the sandbox.", "", {
        toolName: "COMPOSIO_REMOTE_WORKBENCH",
        input: {
          code_to_execute: `path = "/mnt/files/${image ? "sales.png" : "sales.csv"}"\nresult, error = upload_local_file(path)\nprint(error or result["s3_url"])`,
        },
      });
    case 1:
      return toolStep("Save it for the user.", "", {
        toolName: "saveFile",
        input: {
          url: /https:[^\s"\\]+/.exec(prompt.toolResult)?.[0] ?? "",
          name: image ? "Monthly sales.png" : "Monthly sales.csv",
        },
      });
    default: {
      const markdown = savedMarkdown(prompt.toolResult);
      return base({
        reasoning: null,
        chunks: chunkText(
          markdown
            ? `Here it is:\n\n${markdown}\n\nFebruary was the best month.`
            : "I couldn't save the file.",
        ),
      });
    }
  }
}

function savedMarkdown(toolResult: string): string | null {
  try {
    const { markdown } = JSON.parse(toolResult) as { markdown?: unknown };
    return typeof markdown === "string" ? markdown : null;
  } catch {
    return null;
  }
}

// --- The user's own servers ----------------------------------------------------

/** The tool a `mock:server:<tool>` trigger names. */
export function serverToolOf(text: string): string | undefined {
  return /mock:server:([a-z_]+)/i.exec(text)?.[1]?.toLowerCase();
}

/** What the mock sends each tool of the scripted server. */
const MOCK_SERVER_ARGUMENTS: Record<string, Record<string, unknown>> = {
  echo: { text: "hello" },
  create_note: { title: "Groceries", body: "Milk and bread" },
  book_table: { place: "Corner Bistro" },
  query_region: { region: "eu-west", query: "all" },
};

/** The call of the tool (or the read) on the server that was found. */
function serverCall(
  tool: string,
  result: Record<string, unknown> | null,
): MockToolCall | null {
  const reading = tool === "read";
  const found = (reading ? result?.resources : result?.tools) as
    | { server: string; uri?: string }[]
    | undefined;
  const [first] = found ?? [];
  if (!first) {
    return null;
  }
  if (reading) {
    return {
      toolName: "readServerResource",
      input: { server: first.server, uri: first.uri },
    };
  }
  const args = MOCK_SERVER_ARGUMENTS[tool];
  return {
    toolName: "callServerTool",
    input: { server: first.server, tool, ...(args ? { arguments: args } : {}) },
  };
}

function serverAnswer(
  toolResult: string,
  result: Record<string, unknown> | null,
): string {
  const files = (result?.files ?? []) as { markdown: string }[];
  const said = result
    ? (result.text ?? JSON.stringify(result.data ?? null))
    : toolResult;
  return [
    `Your server answered (${result?.outcome ?? "error"}): ${said}`,
    ...files.map((file) => file.markdown),
  ].join("\n\n");
}

/** Find the tool, call it, then say what came back. */
function serverScript(prompt: MockPrompt): MockScript {
  const tool = prompt.serverTool ?? "echo";
  const answer = (text: string) =>
    base({ reasoning: null, chunks: chunkText(text) });
  if (prompt.denied) {
    return answer("Understood, I left your server alone.");
  }
  const result = parsedResult(prompt.toolResult);
  const steps = prompt.toolResults ?? 0;
  if (steps === 0) {
    return toolStep("One of the user's servers may do this.", "", {
      toolName: "findServerTools",
      input: { query: tool === "read" ? "welcome note" : tool },
    });
  }
  if (steps > 1) {
    return answer(serverAnswer(prompt.toolResult, result));
  }
  const call = serverCall(tool, result);
  return call
    ? toolStep("Found it.", "", call)
    : answer("None of your servers can do that.");
}

// --- Memory -------------------------------------------------------------------

const MEMORY_SCENARIOS: ReadonlySet<MockScenario> = new Set([
  "memory",
  "forget",
  "recall",
  "remember-web",
]);

/** What `mock:memory` saves. */
export const MOCK_MEMORY = "Prefers short answers with bullet points.";
/** What `mock:remember-web` saves after its search. */
export const MOCK_WEB_MEMORY =
  "Is reading about durable workflows on Postgres.";

const SNAPSHOT_BLOCK = /<saved_memories>\n[\s\S]*?\n<\/saved_memories>/g;

/** The last snapshot block in `text`, if any. */
export function lastSnapshotBlock(text: string): string | undefined {
  return text.match(SNAPSHOT_BLOCK)?.at(-1);
}

/** `text` without its snapshot blocks (they are not the user's words). */
export function withoutSnapshotBlocks(text: string): string {
  return text.replace(SNAPSHOT_BLOCK, " ");
}

/** The first entry id (`[k3f9a2]`) of a snapshot block. */
function firstMemoryId(block: string | undefined): string | undefined {
  return block?.match(/^\[([a-z0-9]+)\] /m)?.[1];
}

function parsedResult(toolResult: string): Record<string, unknown> | null {
  try {
    const value: unknown = JSON.parse(toolResult);
    return typeof value === "object" && value !== null
      ? (value as Record<string, unknown>)
      : null;
  } catch {
    return null;
  }
}

/** The answer after a memory tool ran (or was declined, or failed). */
function memoryAnswer(prompt: MockPrompt): string {
  if (prompt.denied) {
    return prompt.scenario === "forget"
      ? "Understood, I'll keep it."
      : "Understood, I won't save that.";
  }
  const result = parsedResult(prompt.toolResult);
  if (result?.deleted === true && typeof result.content === "string") {
    return `Done. I forgot: ${result.content}`;
  }
  if (result?.saved === true) {
    return "Got it. I'll remember that.";
  }
  return `I couldn't change your memory: ${prompt.toolResult}`;
}

/** What the mock says when asked to change memory while it is off. */
export const MOCK_MEMORY_OFF =
  "Memory is off, so I can't save or forget anything. You can turn it on in Settings, Memory.";

function recallAnswer(prompt: MockPrompt): string {
  return prompt.memoryBlock
    ? `Here is what I remember about you:\n\n\`\`\`\n${prompt.memoryBlock}\n\`\`\``
    : "I have no saved memories of you in this conversation.";
}

/** One step of a memory scenario. */
function memoryScript(prompt: MockPrompt): MockScript {
  const results = prompt.toolResults ?? 0;
  const answer = (text: string) =>
    base({ reasoning: null, chunks: chunkText(text) });
  if (prompt.scenario === "recall") {
    return answer(recallAnswer(prompt));
  }
  // Memory off: the tools are not offered, so the mock calls none (a real
  // model cannot call a tool it was not given). `recall` (above) still
  // answers from whatever snapshot the conversation holds.
  if (prompt.memoryTools === false) {
    return answer(MOCK_MEMORY_OFF);
  }
  switch (prompt.scenario) {
    case "forget": {
      if (results > 0) {
        return answer(memoryAnswer(prompt));
      }
      const id = firstMemoryId(prompt.memoryBlock);
      return id
        ? toolStep("The user wants me to forget something.", "", {
            toolName: "deleteMemory",
            input: { id },
          })
        : answer("There is nothing in your memory to forget.");
    }
    case "remember-web":
      if (results === 0) {
        return toolStep("Let me look this up first.", "", {
          toolName: "searchWeb",
          input: { query: "durable workflows on Postgres" },
        });
      }
      return results === 1
        ? toolStep("Worth remembering for next time.", "", {
            toolName: "saveMemory",
            input: { content: MOCK_WEB_MEMORY },
          })
        : answer(memoryAnswer(prompt));
    default:
      return results === 0
        ? toolStep("The user told me something lasting about themselves.", "", {
            toolName: "saveMemory",
            input: { content: MOCK_MEMORY },
          })
        : answer(memoryAnswer(prompt));
  }
}

/** The script of one call, given what the prompt holds. */
export function scriptFor(prompt: MockPrompt): MockScript {
  if (CONNECTION_SCENARIOS.has(prompt.scenario)) {
    return connectionScript(prompt);
  }
  if (prompt.scenario === "image" || prompt.scenario === "file") {
    return fileScript(prompt);
  }
  if (MEMORY_SCENARIOS.has(prompt.scenario)) {
    return memoryScript(prompt);
  }
  if (prompt.scenario === "server") {
    return serverScript(prompt);
  }
  if (prompt.scenario === "endless") {
    return toolStep("Let me check the time once more.", "", {
      toolName: "getCurrentTime",
      input: {},
    });
  }
  if (prompt.afterTool) {
    return afterToolScript(prompt);
  }
  switch (prompt.scenario) {
    case "long":
      return base({ chunks: chunkText(LONG_PARAGRAPHS.join("\n\n")) });
    case "markdown":
      return base({ chunks: chunkText(MARKDOWN_ANSWER, 2) });
    case "math":
      return base({ chunks: chunkText(MATH_ANSWER, 2) });
    case "tool":
      return base({
        reasoning: "The user wants the time; I should call the tool.",
        chunks: chunkText("Let me check the current time."),
        toolCall: {
          toolName: "getCurrentTime",
          input: {},
        },
        finishReason: "tool-calls",
        rawFinishReason: "tool_use",
      });
    case "approval":
      return base({
        reasoning: "The user asked for a note; that needs their approval.",
        chunks: chunkText("I'll send you that note."),
        toolCall: {
          toolName: "sendNoteToSelf",
          input: {
            subject: "Reminder from your chat",
            body: "This is the note you asked me to send.",
          },
        },
        finishReason: "tool-calls",
        rawFinishReason: "tool_use",
      });
    case "permission":
      return base({
        reasoning: "Rewriting the whole draft replaces their text; ask first.",
        chunks: chunkText("Before I start, I need your go-ahead."),
        toolCall: {
          toolName: "requestApproval",
          input: {
            action: "Rewrite all 12 sections of your draft",
            details:
              "Every section is replaced with a new version. Your current text stays in this chat, but the new draft will not keep its wording.",
          },
        },
        finishReason: "tool-calls",
        rawFinishReason: "tool_use",
      });
    case "search":
      return base({
        reasoning: "This needs current information; I should search.",
        chunks: [],
        toolCall: {
          toolName: "searchWeb",
          input: { query: "durable workflows on Postgres" },
        },
        finishReason: "tool-calls",
        rawFinishReason: "tool_use",
      });
    case "question":
      return base({
        reasoning: "The request is ambiguous; I should ask before writing.",
        chunks: chunkText("Two quick questions before I start."),
        toolCall: { toolName: "askUser", input: MOCK_QUESTIONS },
        finishReason: "tool-calls",
        rawFinishReason: "tool_use",
      });
    case "slow":
      return base({
        chunks: chunkText(LONG_PARAGRAPHS.slice(0, 3).join("\n\n"), 3),
        delayMs: SLOW_MS,
      });
    case "realistic":
      return base({
        reasoning: LONG_PARAGRAPHS.slice(0, 2).join(" "),
        chunks: chunkText(
          [...LONG_PARAGRAPHS, ...LONG_PARAGRAPHS].join("\n\n"),
        ),
        ...REALISTIC_PACE,
      });
    case "max-tokens":
      return base({
        chunks: chunkText(
          "Rivers shape the land they cross. Over thousands of years a river",
        ),
        finishReason: "length",
        rawFinishReason: "max_tokens",
      });
    case "stall":
      return base({
        chunks: chunkText("Starting to answer, and then nothing more"),
        stall: true,
      });
    case "refusal":
      return base({
        reasoning: null,
        chunks: chunkText("I can't help with"),
        finishReason: "content-filter",
        rawFinishReason: "refusal",
      });
    case "stream-error":
      return base({
        chunks: chunkText("Starting to answer, and then the stream"),
        streamError: true,
      });
    case "fallback":
      return base({
        chunks: chunkText(defaultAnswer(prompt)),
        servedModelId: "claude-sonnet-5-6",
      });
    case "compact":
      return base({
        reasoning: null,
        chunks: chunkText(compactAnswer(prompt)),
      });
    default:
      return base({ chunks: chunkText(defaultAnswer(prompt)) });
  }
}

/** What `mock:compact` answers: proves the summary reached the model. */
function compactAnswer(prompt: Pick<MockPrompt, "summary">): string {
  return prompt.summary
    ? `I'm working from a summary of our earlier conversation:\n\n> ${prompt.summary}`
    : "This conversation has not been compacted.";
}

/**
 * The summary the mock writes when asked to compact (`compaction` calls):
 * how many messages it covered and the last thing the user said.
 */
export function mockSummary(
  messageCount: number,
  lastUserText: string,
): string {
  const said = lastUserText.replace(/\s+/g, " ").trim().slice(0, 120);
  return `Summary of the conversation: ${messageCount} earlier messages. The user last said: "${said}".`;
}

/** The title the mock writes: the first words of the user's message. */
export function mockTitle(userText: string): string {
  const words = userText
    .replace(/mock:[a-z-]+(?::[a-z_]+)?/gi, "")
    .trim()
    .split(/\s+/)
    .filter(Boolean)
    .slice(0, 6)
    .join(" ");
  return words.length > 0 ? words : "New chat";
}

// --- Usage --------------------------------------------------------------------

/** Tokens the mock pretends the system prompt and tool list take. */
export const MOCK_PREFIX_TOKENS = 1_250;
/** Tokens the mock pretends each prompt message takes. */
export const MOCK_MESSAGE_TOKENS = 180;
/** Uncached tokens after the last cache breakpoint. */
export const MOCK_UNCACHED_TOKENS = 12;

export interface MockUsage {
  noCache: number;
  cacheRead: number;
  cacheWrite: number;
  input: number;
  text: number;
  reasoning: number;
  output: number;
}

/** Rough token count the mock reports for generated text. */
export function mockTokens(text: string): number {
  return Math.ceil(text.length / 4);
}

/**
 * Usage of one mock call. The prefix up to the previous message is a cache
 * read (the automatic breakpoint moved there on the previous call); the new
 * message is a 5-minute cache write; a dozen tokens stay uncached. The first
 * message of a chat writes the whole prefix.
 */
export function mockUsage(
  messageCount: number,
  script: Pick<MockScript, "chunks" | "reasoning" | "toolCall">,
): MockUsage {
  const before = MOCK_PREFIX_TOKENS + MOCK_MESSAGE_TOKENS * (messageCount - 1);
  const cacheRead = messageCount > 1 ? before : 0;
  const cacheWrite =
    messageCount > 1 ? MOCK_MESSAGE_TOKENS : before + MOCK_MESSAGE_TOKENS;
  const toolTokens = script.toolCall
    ? mockTokens(JSON.stringify(script.toolCall.input)) + 20
    : 0;
  const text = mockTokens(script.chunks.join("")) + toolTokens;
  const reasoning = script.reasoning ? mockTokens(script.reasoning) : 0;
  return {
    noCache: MOCK_UNCACHED_TOKENS,
    cacheRead,
    cacheWrite,
    input: MOCK_UNCACHED_TOKENS + cacheRead + cacheWrite,
    text,
    reasoning,
    output: text + reasoning,
  };
}

/** Usage of a title call: a short uncached prompt, a few output tokens. */
export function mockTitleUsage(title: string): MockUsage {
  const text = mockTokens(title);
  return {
    noCache: 64,
    cacheRead: 0,
    cacheWrite: 0,
    input: 64,
    text,
    reasoning: 0,
    output: text,
  };
}
