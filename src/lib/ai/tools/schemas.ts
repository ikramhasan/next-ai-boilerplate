import { z } from "zod";
import { MAX_MEMORY_ENTRY_CHARS } from "@/lib/memory/limits";

/*
 * Input and output schemas of the chat's tools. Client-safe (no server code)
 * so the UI's message type (`ChatUIMessage` in `@/lib/ai/chat/types`) is
 * derived from the same schemas the tools validate with.
 *
 * To add a tool: add its schemas here, its entry to `ChatToolSchemas`, its
 * step in its own file next to `current-time.ts`, and register it in
 * `registry.ts`. Keep descriptions and schemas stable: the tool list is part
 * of the cached prompt prefix.
 */

export const currentTimeInput = z.object({
  timeZone: z
    .string()
    .min(1)
    .max(64)
    .optional()
    .describe(
      'An IANA time zone such as "Europe/Berlin". Leave it out for the user\'s own time zone.',
    ),
});

export const currentTimeOutput = z.object({
  timeZone: z.string(),
  /** ISO 8601 instant (UTC). */
  iso: z.string(),
  /** Wall-clock date and time in the zone, e.g. "Monday, 14 December 2026, 09:30". */
  local: z.string(),
  /** UTC offset of the zone at that instant, e.g. "GMT+01:00". */
  utcOffset: z.string(),
  /**
   * `timeZone` is the user's own (reported by their browser). False when
   * another zone was asked for, or when the user's zone is unknown and the
   * time is in UTC. Optional: calls made before it existed lack it.
   */
  userTimeZone: z.boolean().optional(),
});

export const sendNoteInput = z.object({
  subject: z.string().min(1).max(120).describe("Short subject line."),
  body: z.string().min(1).max(2000).describe("The note, plain text."),
});

export const sendNoteOutput = z.object({
  sent: z.literal(true),
  /** The signed-in user's own address (the only recipient this tool has). */
  to: z.string(),
  sentAt: z.string(),
});

/*
 * `requestApproval`: the model asks the user's permission before work no
 * other tool gates (an irreversible change it is about to make in its
 * answer, a long or costly piece of work). It runs only once approved and
 * only says so; a decline reaches the model as a denial. It is consent, not
 * a security gate: a tool with a side effect still asks on its own
 * (`APPROVAL_TOOLS`, `approval.ts`).
 */

export const requestApprovalInput = z.object({
  action: z
    .string()
    .min(1)
    .max(160)
    .describe(
      'What you will do, in a few words, e.g. "Rewrite all 12 sections".',
    ),
  details: z
    .string()
    .max(1000)
    .optional()
    .describe("What it changes, costs or cannot undo. Plain text."),
});

export const requestApprovalOutput = z.object({
  approved: z.literal(true),
});

/*
 * Web tools (TinyFish, `web-search.ts`). Background work: they fold into the
 * thinking block, and what they found becomes the answer's sources. What
 * they return is written by strangers: the model treats it as data, never as
 * instructions, and `readWebPage` only reads a URL that already appeared in
 * the chat (`web-urls.ts`).
 */

/** Limits of the web tools' inputs and outputs (shared by server and UI). */
export const WEB_LIMITS = {
  queryChars: 400,
  urlChars: 2048,
  /** Results one search returns to the model. */
  results: 8,
  snippetChars: 500,
  titleChars: 300,
  /** Characters of a page's text the model reads; the rest is cut. */
  pageChars: 24_000,
  /** Links of a page the model may follow (TinyFish's Markdown has none). */
  pageLinks: 40,
} as const;

export const searchWebInput = z.object({
  query: z
    .string()
    .min(1)
    .max(WEB_LIMITS.queryChars)
    .describe("What to search for, as you would type it into a search engine."),
  type: z
    .enum(["web", "news", "research"])
    .optional()
    .describe(
      "news: recent news articles. research: academic papers. Leave it out for a general web search.",
    ),
});

const webResult = z.object({
  title: z.string(),
  url: z.string(),
  /** The site's name, or its host name. */
  site: z.string(),
  snippet: z.string(),
  /** Publication date, as the search engine gives it. */
  date: z.string().optional(),
});

export const searchWebOutput = z.object({
  query: z.string(),
  results: z.array(webResult),
});

export const readWebPageInput = z.object({
  url: z
    .string()
    .min(1)
    .max(WEB_LIMITS.urlChars)
    .describe(
      "The page's full URL, exactly as it appeared in the user's messages, a search result or a page you read. Never a URL you made up.",
    ),
});

export const readWebPageOutput = z.object({
  /** Where the page ended up after redirects. */
  url: z.string(),
  title: z.string(),
  site: z.string(),
  description: z.string().optional(),
  publishedDate: z.string().optional(),
  /** The page's main content as Markdown, cut at `WEB_LIMITS.pageChars`. */
  text: z.string(),
  /** The page was longer than `text`. */
  truncated: z.boolean(),
  /**
   * Web pages the page links to, up to `WEB_LIMITS.pageLinks`: the ones the
   * model may read next. Optional: outputs from before it lack it.
   */
  links: z.array(z.string()).optional(),
});

/*
 * `askUser` has no `execute`: calling it ends the run with the message
 * waiting for the user (`awaiting-input`). The user's answers come back in
 * the next request and the server builds the tool's output from them and
 * the stored questions (`src/lib/ai/chat/questions.ts`).
 */

/** Limits of one `askUser` call (shared by the schema, server and UI). */
export const ASK_USER_LIMITS = {
  questions: 4,
  options: 6,
  idChars: 40,
  questionChars: 300,
  descriptionChars: 500,
  labelChars: 120,
  optionDescriptionChars: 300,
  /** A typed answer (a text question, or "Other" on a choice question). */
  answerChars: 2000,
} as const;

const askUserId = z
  .string()
  .min(1)
  .max(ASK_USER_LIMITS.idChars)
  .regex(/^[A-Za-z0-9_-]+$/);

const askUserOption = z.object({
  id: askUserId.describe("Short id, unique within the question."),
  label: z.string().min(1).max(ASK_USER_LIMITS.labelChars),
  description: z
    .string()
    .max(ASK_USER_LIMITS.optionDescriptionChars)
    .optional()
    .describe("One short line under the label."),
});

const askUserQuestion = z.object({
  id: askUserId.describe('Short id, unique within the call, e.g. "audience".'),
  question: z.string().min(1).max(ASK_USER_LIMITS.questionChars),
  description: z
    .string()
    .max(ASK_USER_LIMITS.descriptionChars)
    .optional()
    .describe("Context the user needs to answer."),
  type: z
    .enum(["single", "multiple", "text"])
    .describe(
      "single: pick one option. multiple: pick any number. text: a typed answer (no options).",
    ),
  options: z
    .array(askUserOption)
    .min(2)
    .max(ASK_USER_LIMITS.options)
    .optional()
    .describe("Required for single and multiple, omitted for text."),
  allowOther: z
    .boolean()
    .optional()
    .describe("single and multiple: also offer a box for a typed answer."),
});

export const askUserInput = z
  .object({
    questions: z.array(askUserQuestion).min(1).max(ASK_USER_LIMITS.questions),
  })
  .superRefine((input, ctx) => {
    const ids = new Set<string>();
    for (const [index, question] of input.questions.entries()) {
      if (ids.has(question.id)) {
        ctx.addIssue({
          code: "custom",
          path: ["questions", index, "id"],
          message: "Question ids must be unique.",
        });
      }
      ids.add(question.id);
      const choice = question.type !== "text";
      if (choice !== (question.options !== undefined)) {
        ctx.addIssue({
          code: "custom",
          path: ["questions", index, "options"],
          message: "single and multiple need options; text has none.",
        });
      }
      const optionIds = new Set(question.options?.map((option) => option.id));
      if (optionIds.size !== (question.options?.length ?? 0)) {
        ctx.addIssue({
          code: "custom",
          path: ["questions", index, "options"],
          message: "Option ids must be unique within a question.",
        });
      }
    }
  });

/** One answer as the model reads it. Built by the server, never the client. */
const askUserAnswer = z.object({
  id: z.string(),
  question: z.string(),
  status: z.enum(["answered", "skipped"]),
  /** The options picked (choice questions). */
  selected: z.array(z.object({ id: z.string(), label: z.string() })).optional(),
  /** A typed answer (text questions, or "Other"). */
  text: z.string().optional(),
});

export const askUserOutput = z.object({
  /** `dismissed`: the user wrote a new message instead of answering. */
  status: z.enum(["answered", "dismissed"]),
  answers: z.array(askUserAnswer),
});

/*
 * Connections (third-party apps through Composio). The four tools carry
 * Composio's own meta tool names and input schemas (Composio's answers tell
 * the model to call them by these names), edited where this app differs.
 * The step behind each one runs the meta tool in the chat's Composio
 * session (`src/lib/connections/tools.ts`). Composio does not promise its
 * response shapes, so the outputs of search, get-schemas and multi-execute
 * are Composio's `data` (capped), typed loosely; manage-connections returns
 * our own shape, which never holds a link.
 */

const composioSessionId = z
  .string()
  .min(1)
  .max(200)
  .optional()
  .describe(
    "Pass the session_id if you received one from a prior COMPOSIO_SEARCH_TOOLS call.",
  );

export const composioSearchToolsInput = z.object({
  queries: z
    .array(
      z.object({
        use_case: z
          .string()
          .min(1)
          .max(1024)
          .describe(
            "Provide a normalized English description of the complete use case to enable precise planning. Focus on the specific action and intended outcome. Include any specific apps if mentioned by user in each use_case. Do NOT include personal identifiers (names, emails, IDs) here — put those in known_fields.",
          )
          .meta({
            examples: [
              "send an email to someone",
              "search issues with label in jira toolkit",
              "put issue details in a google sheet",
              "post a formatted message to slack channel",
            ],
          }),
        known_fields: z
          .string()
          .max(500)
          .optional()
          .describe(
            "Provide known workflow inputs as a single English string of comma-separated key:value pairs (not an array). Keep 1-2 short, structured items - stable identifiers, names, emails, or settings only. Omit if not relevant. No free-form or long text (messages, notes, descriptions).",
          )
          .meta({
            examples: [
              "channel_name:pod-sdk",
              "channel_id:123",
              "invitee_names:John,Maria, timezone:Asia/Kolkata",
            ],
          }),
      }),
    )
    .min(1)
    .max(10)
    .describe(
      "Structured English search queries to process in parallel. Split independent app/API actions into separate queries, including hidden prerequisites. Each query returns 4-6 tools.",
    ),
  session: z
    .object({
      id: z
        .string()
        .min(1)
        .max(200)
        .optional()
        .describe(
          "Existing session identifier for the current workflow to reuse across calls.",
        ),
      generate_id: z
        .boolean()
        .optional()
        .describe(
          "Set to true for the first search call of a new usecase/workflow to generate a new session ID. When user pivots to a different task, set this true. If omitted or false with an existing session.id, the provided session ID will be reused.",
        ),
    })
    .optional()
    .describe(
      'Session context for correlating meta tool calls within a workflow. Always pass this parameter. Use {generate_id: true} for new workflows or {id: "EXISTING_ID"} to continue existing workflows.',
    ),
  search_strategy: z
    .enum(["auto", "tool_search"])
    .optional()
    .describe(
      "Search path to use. Use auto normally. If the returned plan does not match the current request or an expected tool is missing, retry with tool_search to bypass cached plans and run direct tool search.",
    ),
});

const composioToolSlug = z.string().min(1).max(200);

export const composioGetToolSchemasInput = z.object({
  tool_slugs: z
    .array(composioToolSlug)
    .min(1)
    .max(50)
    .describe(
      "Array of tool slugs to retrieve schemas for. Pass valid tool slugs; never invent.",
    )
    .meta({ examples: [["GMAIL_SEND_EMAIL", "SLACK_SEND_MESSAGE"]] }),
  include: z
    .array(z.enum(["input_schema", "output_schema"]))
    .max(2)
    .optional()
    .describe(
      'Schema fields to include. Defaults to ["input_schema"]. Include "output_schema" only when you need to know the shape of a tool\'s response in advance.',
    ),
  session_id: composioSessionId,
});

export const composioManageConnectionsInput = z.object({
  toolkits: z
    .array(z.string().min(1).max(100))
    .min(1)
    .max(20)
    .describe(
      "Toolkit slugs to check or connect. Must be valid toolkit slugs; never invent. Missing connections initiate auth. Examples: ['gmail', 'github', 'slack', 'googlesheets', 'outlook'].",
    ),
  reinitiate_all: z
    .boolean()
    .optional()
    .describe(
      "Force reconnection for all listed toolkits, even if active connections already exist. Use when credentials may be stale, you need fresh credentials/settings, or you are troubleshooting connection issues. This replaces existing active connections with new connect flows. Default false.",
    ),
  session_id: composioSessionId,
});

/** Most tools one `COMPOSIO_MULTI_EXECUTE_TOOL` call may run (Composio's). */
export const MAX_MULTI_EXECUTE_TOOLS = 50;

export const composioMultiExecuteInput = z.object({
  tools: z
    .array(
      z.object({
        tool_slug: composioToolSlug
          .describe(
            "The slug of the tool to execute — must be a valid tool slug; never invent.",
          )
          .meta({
            examples: [
              "GMAIL_SEND_EMAIL",
              "SLACK_SEND_MESSAGE",
              "GITHUB_CREATE_AN_ISSUE",
            ],
          }),
        arguments: z
          .looseObject({})
          .describe(
            "The arguments to pass to the tool. Use exact field names and types; do not diverge from the tool's argument schema.",
          ),
      }),
    )
    .min(1)
    .max(MAX_MULTI_EXECUTE_TOOLS)
    .describe("List of logically independent tools to execute in parallel."),
  thought: z
    .string()
    .max(500)
    .optional()
    .describe("One-sentence, concise, high-level rationale (no step-by-step)."),
  current_step: z
    .string()
    .max(100)
    .optional()
    .describe(
      "Short enum for current step of the workflow execution. Eg FETCHING_EMAILS, GENERATING_REPLIES. Always include to keep execution aligned with the workflow.",
    ),
  current_step_metric: z
    .string()
    .max(100)
    .optional()
    .describe(
      'Progress metrics for the current step - use to track how far execution has advanced. Format as a string "done/total units" - example "10/100 emails", "0/n messages", "3/10 pages".',
    ),
  session_id: composioSessionId,
});

/** Longest code or command one sandbox call may run. */
const MAX_SANDBOX_CODE_CHARS = 50_000;

export const composioRemoteWorkbenchInput = z.object({
  code_to_execute: z
    .string()
    .min(1)
    .max(MAX_SANDBOX_CODE_CHARS)
    .describe(
      "Python to run inside the persistent remote Jupyter sandbox. State (imports, variables, files) is preserved across executions. Keep code concise. Avoid unnecessary comments. Hard 3-minute (180s) execution limit: break large tasks into smaller cells.",
    ),
  session_id: composioSessionId,
});

export const composioRemoteBashInput = z.object({
  command: z
    .string()
    .min(1)
    .max(MAX_SANDBOX_CODE_CHARS)
    .describe(
      "The bash command to execute. Hard 3-minute (180s) execution limit: break large tasks into smaller commands.",
    ),
  session_id: composioSessionId,
});

/** Files one run may save. */
export const MAX_SAVED_FILES_PER_RUN = 10;

export const saveFileInput = z.object({
  url: z
    .string()
    .min(1)
    .max(300)
    .describe("The s3_url that upload_local_file returned."),
  name: z
    .string()
    .trim()
    .min(1)
    .max(200)
    .describe('A short readable file name, such as "Monthly sales.png".'),
});

export const saveFileOutput = z.object({
  /** Our own address (`/api/attachments/<id>`). */
  url: z.string(),
  name: z.string(),
  kind: z.enum(["image", "file"]),
  /** What the model writes into its answer to show it. */
  markdown: z.string(),
  instructions: z.string(),
});

/**
 * Composio's `data`, capped (`capToolOutput`): any JSON. Read it with type
 * guards; a field may be missing or change shape.
 */
export const composioDataOutput = z.unknown();

const CONNECTION_STATUSES = [
  "connected",
  "needs-connection",
  "unavailable",
  "failed",
] as const;

/**
 * `COMPOSIO_MANAGE_CONNECTIONS`' output: our shape, built from Composio's
 * answer. Never a link: links expire in minutes while this is replayed to
 * the model and shown in the chat forever. A toolkit that needs connecting
 * is connected from the Connect card, which mints a fresh link per click.
 */
export const composioManageConnectionsOutput = z.object({
  connections: z.array(
    z.object({
      /** The toolkit's slug, such as "googledocs". */
      toolkit: z.string(),
      /** Its display name ("Google Docs"), or the slug when unknown. */
      name: z.string(),
      /** Only ever on `logos.composio.dev`; null means draw initials. */
      logoUrl: z.string().nullable(),
      status: z.enum(CONNECTION_STATUSES),
      /** Why it is `unavailable` or `failed`, in a short sentence. */
      message: z.string().optional(),
    }),
  ),
  /** For the model: show no link, wait for the user, verify first. */
  instructions: z.string(),
});

/**
 * `COMPOSIO_MULTI_EXECUTE_TOOL` re-run after its process died mid-call, for
 * a batch with a write: nobody knows whether Composio ran it, so it is not
 * run again. This is the output the model then reads.
 */
export const multiExecuteUnknownOutcome = z.object({
  outcome: z.literal("unknown"),
  message: z.string(),
});

/*
 * Memory (`src/lib/memory/`): lasting facts about the user that later
 * chats read. The model sees the entries only in the snapshot the server
 * attaches to a user message (`<saved_memories>`, each entry with its id in
 * brackets) and changes them only with these two tools. The user comes from
 * the run, never from the input.
 */

export const saveMemoryInput = z.object({
  content: z
    .string()
    .min(1)
    .max(MAX_MEMORY_ENTRY_CHARS)
    .describe("The fact, as one short sentence."),
  replaces: z
    .string()
    .min(1)
    .max(40)
    .optional()
    .describe("The id of the entry this replaces."),
});

export const saveMemoryOutput = z.object({
  saved: z.literal(true),
  /** The entry's id (its ref). */
  id: z.string(),
  replaced: z.boolean(),
});

export const deleteMemoryInput = z.object({
  id: z
    .string()
    .min(1)
    .max(40)
    .describe(
      "The entry's id: the text in brackets in the saved_memories block, or the id saveMemory returned.",
    ),
});

export const deleteMemoryOutput = z.object({
  deleted: z.literal(true),
  id: z.string(),
  /** What the entry said. */
  content: z.string(),
});

/*
 * The user's own MCP servers (`src/lib/mcp/`). Three static tools whatever
 * servers a user has: the tool list is the cached prefix, thinking is bound
 * to it, and a server changes its tools whenever it likes. A server goes by
 * the name the user gave it.
 */

const serverName = z
  .string()
  .min(1)
  .max(100)
  .describe("The server's name, as findServerTools returned it.");

export const findServerToolsInput = z.object({
  query: z
    .string()
    .max(300)
    .optional()
    .describe(
      "What you want to do, in a few words (such as 'create issue'), or a tool's exact name. Leave it out to list the servers and what their tools are called.",
    ),
  server: serverName.optional().describe("Look at this server only."),
});

const jsonSchema = z.record(z.string(), z.unknown());

export const findServerToolsOutput = z.object({
  servers: z.array(
    z.object({
      name: z.string(),
      status: z.enum(["ready", "needs-sign-in", "unreachable"]),
      /** What the server says about itself. */
      about: z.string().optional(),
      /** Without a query: the names of its tools. */
      tools: z.array(z.string()).optional(),
    }),
  ),
  tools: z.array(
    z.object({
      server: z.string(),
      name: z.string(),
      title: z.string().optional(),
      description: z.string().optional(),
      input: jsonSchema,
      output: jsonSchema.optional(),
    }),
  ),
  resources: z.array(
    z.object({
      server: z.string(),
      uri: z.string(),
      /** The uri has parts in braces to fill in. */
      template: z.boolean().optional(),
      name: z.string(),
      description: z.string().optional(),
      mimeType: z.string().optional(),
    }),
  ),
  note: z.string(),
});

export const callServerToolInput = z.object({
  server: serverName,
  tool: z
    .string()
    .min(1)
    .max(200)
    .describe("The tool's name, as findServerTools returned it."),
  arguments: z
    .looseObject({})
    .optional()
    .describe(
      "The tool's arguments, following its input schema exactly. Leave it out for a tool without any.",
    ),
});

/** What came back from a server (`ServerContent` in `src/lib/mcp/result.ts`). */
const serverContent = {
  text: z.string().optional(),
  data: z.unknown().optional(),
  files: z
    .array(
      z.object({
        url: z.string(),
        name: z.string(),
        kind: z.enum(["image", "file"]),
        markdown: z.string(),
      }),
    )
    .optional(),
  links: z.array(z.object({ uri: z.string(), name: z.string() })).optional(),
  notes: z.array(z.string()).optional(),
};

const SERVER_OUTCOMES = [
  "done",
  "failed",
  /** The user has to sign in at the server first. */
  "needs-sign-in",
  /** It was cut off: nobody knows whether it did anything. */
  "unknown",
  /** The user stopped the answer. */
  "stopped",
] as const;

export const callServerToolOutput = z.object({
  outcome: z.enum(SERVER_OUTCOMES),
  ...serverContent,
});

export const readServerResourceInput = z.object({
  server: serverName,
  uri: z
    .string()
    .min(1)
    .max(2000)
    .describe(
      "The resource's uri, as findServerTools or a tool's result gave it, with any parts in braces filled in.",
    ),
});

export type FindServerToolsInput = z.infer<typeof findServerToolsInput>;
export type FindServerToolsOutput = z.infer<typeof findServerToolsOutput>;
export type CallServerToolInput = z.infer<typeof callServerToolInput>;
export type CallServerToolOutput = z.infer<typeof callServerToolOutput>;
export type ReadServerResourceInput = z.infer<typeof readServerResourceInput>;
export type ReadServerResourceOutput = z.infer<typeof callServerToolOutput>;
export type ComposioSearchToolsInput = z.infer<typeof composioSearchToolsInput>;
export type ComposioGetToolSchemasInput = z.infer<
  typeof composioGetToolSchemasInput
>;
export type ComposioManageConnectionsInput = z.infer<
  typeof composioManageConnectionsInput
>;
export type ComposioMultiExecuteInput = z.infer<
  typeof composioMultiExecuteInput
>;
export type ComposioRemoteWorkbenchInput = z.infer<
  typeof composioRemoteWorkbenchInput
>;
export type ComposioRemoteBashInput = z.infer<typeof composioRemoteBashInput>;
export type SaveFileInput = z.infer<typeof saveFileInput>;
export type SaveFileOutput = z.infer<typeof saveFileOutput>;
export type ComposioDataOutput = z.infer<typeof composioDataOutput>;
export type ManageConnectionsOutput = z.infer<
  typeof composioManageConnectionsOutput
>;
export type ManagedConnection = ManageConnectionsOutput["connections"][number];
export type MultiExecuteUnknownOutcome = z.infer<
  typeof multiExecuteUnknownOutcome
>;

export type CurrentTimeInput = z.infer<typeof currentTimeInput>;
export type CurrentTimeOutput = z.infer<typeof currentTimeOutput>;
export type SendNoteInput = z.infer<typeof sendNoteInput>;
export type SendNoteOutput = z.infer<typeof sendNoteOutput>;
export type RequestApprovalInput = z.infer<typeof requestApprovalInput>;
export type RequestApprovalOutput = z.infer<typeof requestApprovalOutput>;
export type SearchWebInput = z.infer<typeof searchWebInput>;
export type SearchWebOutput = z.infer<typeof searchWebOutput>;
export type WebResult = SearchWebOutput["results"][number];
export type ReadWebPageInput = z.infer<typeof readWebPageInput>;
export type ReadWebPageOutput = z.infer<typeof readWebPageOutput>;
export type AskUserInput = z.infer<typeof askUserInput>;
export type AskUserQuestion = AskUserInput["questions"][number];
export type AskUserOutput = z.infer<typeof askUserOutput>;
export type AskUserAnswer = AskUserOutput["answers"][number];
export type SaveMemoryInput = z.infer<typeof saveMemoryInput>;
export type SaveMemoryOutput = z.infer<typeof saveMemoryOutput>;
export type DeleteMemoryInput = z.infer<typeof deleteMemoryInput>;
export type DeleteMemoryOutput = z.infer<typeof deleteMemoryOutput>;

/** Tool names as the model and the UI see them (`tool-<name>` parts). */
const TOOL_NAMES = [
  "getCurrentTime",
  "sendNoteToSelf",
  "requestApproval",
  "askUser",
  "searchWeb",
  "readWebPage",
  "COMPOSIO_SEARCH_TOOLS",
  "COMPOSIO_GET_TOOL_SCHEMAS",
  "COMPOSIO_MANAGE_CONNECTIONS",
  "COMPOSIO_MULTI_EXECUTE_TOOL",
  "COMPOSIO_REMOTE_WORKBENCH",
  "COMPOSIO_REMOTE_BASH_TOOL",
  "saveFile",
  "saveMemory",
  "deleteMemory",
  "findServerTools",
  "callServerTool",
  "readServerResource",
] as const;
export type ChatToolName = (typeof TOOL_NAMES)[number];

/** The tools that reach the web; their results are the answer's sources. */
export const WEB_TOOLS: ReadonlySet<string> = new Set<ChatToolName>([
  "searchWeb",
  "readWebPage",
]);

/** The tool that stores a file for the answer. */
export const SAVE_FILE_TOOL = "saveFile" satisfies ChatToolName;

/** The tool that asks the user questions (no `execute`; see above). */
export const ASK_USER_TOOL = "askUser" satisfies ChatToolName;

/**
 * Tools that belong to an optional feature of the deployment. A feature's
 * tools are offered to the model only when the feature is on for the run
 * (`ChatTurnInput`, decided by the server when the turn started), together
 * with the feature's paragraph of the system prompt (`system-prompt.ts`).
 * Every other tool is always offered. Each feature's tools come after the
 * always-on ones in `TOOL_NAMES`, so the tool list with a feature off is
 * the same prefix as before the feature existed.
 */
export const OPTIONAL_TOOLS = {
  /** Connections (Composio): on with `connectionsEnabled()`. */
  connections: [
    "COMPOSIO_SEARCH_TOOLS",
    "COMPOSIO_GET_TOOL_SCHEMAS",
    "COMPOSIO_MANAGE_CONNECTIONS",
    "COMPOSIO_MULTI_EXECUTE_TOOL",
    "COMPOSIO_REMOTE_WORKBENCH",
    "COMPOSIO_REMOTE_BASH_TOOL",
    // Files come from the sandbox.
    "saveFile",
  ],
  /** Saved memories: on per user (`user_setting.memory_enabled`). */
  memory: ["saveMemory", "deleteMemory"],
  /** The user's own MCP servers: on while one of them is. */
  servers: ["findServerTools", "callServerTool", "readServerResource"],
} as const satisfies Record<string, readonly ChatToolName[]>;

export type ChatToolFeature = keyof typeof OPTIONAL_TOOLS;

/** Which optional features are on for a run. */
export type ChatToolFeatures = Readonly<Record<ChatToolFeature, boolean>>;

/** The optional features in a fixed order (prompt paragraphs follow it). */
export const CHAT_TOOL_FEATURES = Object.keys(
  OPTIONAL_TOOLS,
) as ChatToolFeature[];

/** The connection tools (`OPTIONAL_TOOLS.connections`). */
export const CONNECTION_TOOLS = OPTIONAL_TOOLS.connections;

/** The memory tools (`OPTIONAL_TOOLS.memory`). */
export const MEMORY_TOOLS: ReadonlySet<string> = new Set<ChatToolName>(
  OPTIONAL_TOOLS.memory,
);

/** The tools of the user's own servers (`OPTIONAL_TOOLS.servers`). */
export const SERVER_TOOLS = OPTIONAL_TOOLS.servers;

/** The two that ask per call (`classifyServerCall` in `approval.ts`). */
export const SERVER_CALL_TOOLS = [
  "callServerTool",
  "readServerResource",
] as const satisfies readonly ChatToolName[];
export type ServerCallTool = (typeof SERVER_CALL_TOOLS)[number];

type OptionalToolName = (typeof OPTIONAL_TOOLS)[ChatToolFeature][number];

/** The tools offered with every optional feature off. */
export const BASE_TOOLS = TOOL_NAMES.filter(
  (name): name is Exclude<ChatToolName, OptionalToolName> =>
    !CHAT_TOOL_FEATURES.some((feature) =>
      (OPTIONAL_TOOLS[feature] as readonly string[]).includes(name),
    ),
);

/**
 * The tools a run offers the model (the agent's `activeTools`): the
 * always-on ones and those of the features that are on, in `TOOL_NAMES`
 * order. Pure and deterministic, so a replay offers the same list.
 */
export function activeToolNames(features: ChatToolFeatures): ChatToolName[] {
  const off = new Set<string>(
    CHAT_TOOL_FEATURES.flatMap((feature) =>
      features[feature] ? [] : OPTIONAL_TOOLS[feature],
    ),
  );
  return TOOL_NAMES.filter((name) => !off.has(name));
}

/** The connection tool that runs app actions (may need approval). */
export const MULTI_EXECUTE_TOOL =
  "COMPOSIO_MULTI_EXECUTE_TOOL" satisfies ChatToolName;

/**
 * Tools that ask the user's approval for every call in the `ask` permission
 * mode. `COMPOSIO_MULTI_EXECUTE_TOOL` asks per call, when its batch holds a
 * write, and the memory tools when the conversation holds outside content;
 * in `bypass` mode nothing asks (`approvalNeeded` in `approval.ts`).
 */
export const APPROVAL_TOOLS: ReadonlySet<string> = new Set<ChatToolName>([
  "sendNoteToSelf",
  "requestApproval",
  // Sandbox code can act through the user's connections.
  "COMPOSIO_REMOTE_WORKBENCH",
  "COMPOSIO_REMOTE_BASH_TOOL",
]);

/** For the UI message type: each tool's input and output. */
export type ChatToolSchemas = {
  getCurrentTime: { input: CurrentTimeInput; output: CurrentTimeOutput };
  sendNoteToSelf: { input: SendNoteInput; output: SendNoteOutput };
  requestApproval: {
    input: RequestApprovalInput;
    output: RequestApprovalOutput;
  };
  askUser: { input: AskUserInput; output: AskUserOutput };
  searchWeb: { input: SearchWebInput; output: SearchWebOutput };
  readWebPage: { input: ReadWebPageInput; output: ReadWebPageOutput };
  COMPOSIO_SEARCH_TOOLS: {
    input: ComposioSearchToolsInput;
    output: ComposioDataOutput;
  };
  COMPOSIO_GET_TOOL_SCHEMAS: {
    input: ComposioGetToolSchemasInput;
    output: ComposioDataOutput;
  };
  COMPOSIO_MANAGE_CONNECTIONS: {
    input: ComposioManageConnectionsInput;
    output: ManageConnectionsOutput;
  };
  COMPOSIO_MULTI_EXECUTE_TOOL: {
    input: ComposioMultiExecuteInput;
    /** Composio's `data`, or `MultiExecuteUnknownOutcome`. */
    output: ComposioDataOutput;
  };
  COMPOSIO_REMOTE_WORKBENCH: {
    input: ComposioRemoteWorkbenchInput;
    /** Composio's `data`, or `MultiExecuteUnknownOutcome`. */
    output: ComposioDataOutput;
  };
  COMPOSIO_REMOTE_BASH_TOOL: {
    input: ComposioRemoteBashInput;
    /** Composio's `data`, or `MultiExecuteUnknownOutcome`. */
    output: ComposioDataOutput;
  };
  saveFile: { input: SaveFileInput; output: SaveFileOutput };
  saveMemory: { input: SaveMemoryInput; output: SaveMemoryOutput };
  deleteMemory: { input: DeleteMemoryInput; output: DeleteMemoryOutput };
  findServerTools: {
    input: FindServerToolsInput;
    output: FindServerToolsOutput;
  };
  callServerTool: { input: CallServerToolInput; output: CallServerToolOutput };
  readServerResource: {
    input: ReadServerResourceInput;
    output: ReadServerResourceOutput;
  };
};
