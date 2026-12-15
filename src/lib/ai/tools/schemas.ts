import { z } from "zod";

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
 * a security gate: a tool with a side effect still sets `needsApproval`.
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

/** Tool names as the model and the UI see them (`tool-<name>` parts). */
const TOOL_NAMES = [
  "getCurrentTime",
  "sendNoteToSelf",
  "requestApproval",
  "askUser",
  "searchWeb",
  "readWebPage",
] as const;
export type ChatToolName = (typeof TOOL_NAMES)[number];

/** The tools that reach the web; their results are the answer's sources. */
export const WEB_TOOLS: ReadonlySet<string> = new Set<ChatToolName>([
  "searchWeb",
  "readWebPage",
]);

/** The tool that asks the user questions (no `execute`; see above). */
export const ASK_USER_TOOL = "askUser" satisfies ChatToolName;

/** Tools that run only after the user approves the call. */
export const APPROVAL_TOOLS: ReadonlySet<string> = new Set<ChatToolName>([
  "sendNoteToSelf",
  "requestApproval",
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
};
