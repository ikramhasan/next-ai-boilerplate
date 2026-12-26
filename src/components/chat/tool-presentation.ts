import {
  BookOpenIcon,
  BrainIcon,
  ClockIcon,
  CodeIcon,
  FileDownIcon,
  GlobeIcon,
  type LucideIcon,
  MailIcon,
  MessageCircleQuestionIcon,
  PlugIcon,
  SearchIcon,
  ServerIcon,
  ShieldCheckIcon,
  TerminalIcon,
  WrenchIcon,
  ZapIcon,
} from "lucide-react";
import { useLocale, useTranslations } from "next-intl";
import type { Locale } from "@/i18n/config";
import type { AppHref } from "@/i18n/navigation";
import type {
  CallServerToolInput,
  CallServerToolOutput,
  ChatToolName,
  ChatToolSchemas,
  ComposioMultiExecuteInput,
  ManagedConnection,
  ReadServerResourceInput,
  ReadServerResourceOutput,
} from "@/lib/ai/tools/schemas";
import { siteOf } from "@/lib/ai/tools/web-urls";
import { humanizeToolSlug } from "@/lib/connections/tool-output";
import type {
  SharedMultiExecuteOutput,
  SharedToolSchemas,
} from "@/lib/sharing/types";
import { clockFormat, listFormat } from "./intl-formats";
import {
  type ArgumentLine,
  everyArgument,
  humanizeKey,
  summarizeArguments,
  truncate,
} from "./tool-arguments";

/*
 * How each tool appears in a message. Every tool in `TOOL_NAMES` must have
 * an entry (the type below is keyed by tool name, so a new tool does not
 * compile without one).
 *
 * - `background`: work the model does on its own (reading the time, a
 *   search). It is one step of the activity row it ran in, with the
 *   thinking around it ("Searched the web", `activity-block.tsx`).
 * - `foreground`: the user takes part or must see it happen (a question, an
 *   approval, a side effect). It is a row of its own where it happened
 *   (`tool-part.tsx`); while it waits for the user, the request sits in the
 *   composer's tray (`chat-tray.tsx`).
 *
 * No tool ever shows its raw input or output (JSON) to the user: a tool says
 * what it did in a sentence built from its typed input and output, in the
 * viewer's language (`chat.tools` in the messages, through `ToolWords`).
 *
 * Every tool also says, in `shared`, what a viewer of a shared chat reads
 * (`/share/<id>`): someone other than the owner, reading a snapshot. Its
 * steps are the shared projection (`SharedToolSchemas`: no owner's address,
 * maybe no time zone, no connection data), and its words never address the
 * reader as the one who asked ("your email") nor reveal the owner. It is
 * required, so a new tool does not compile until someone writes its viewer
 * wording.
 */

/** Who reads the message: the chat's owner, or a viewer of a share. */
export type ChatAudience = "owner" | "shared";

export type ToolKind = "background" | "foreground";

/** A tool call's state as the presentation sees it. */
export type ToolStepState = "running" | "done" | "error";

export interface ToolStep<Input, Output> {
  state: ToolStepState;
  /** Undefined while the input streams in. */
  input: Partial<Input> | undefined;
  output: Output | undefined;
}

/** A translator for `chat.tools` (`useTranslations("chat.tools")`). */
type ToolTranslator = ReturnType<typeof useTranslations<"chat.tools">>;

/** What a presentation words its sentences with: the viewer's language. */
export interface ToolWords {
  t: ToolTranslator;
  locale: Locale;
}

export interface ToolPresentation<Input = unknown, Output = unknown> {
  kind: ToolKind;
  icon: LucideIcon;
  /** One sentence for the step, such as "Checked the time in Berlin". */
  label: (step: ToolStep<Input, Output>, words: ToolWords) => string;
  /** An optional short fact after the label, such as "09:30". */
  detail?: (
    step: ToolStep<Input, Output>,
    words: ToolWords,
  ) => string | undefined;
  /**
   * A page where the user manages what the call did ("Manage"): a link on the finished card (and on an approval's answer),
   * never in someone else's chat (`readOnly`), where it would lead to the
   * viewer's own page.
   */
  link?: (
    step: ToolStep<Input, Output>,
    words: ToolWords,
  ) => ToolLink | undefined;
  /** What a foreground card shows of the call, in words: a title and body. */
  preview?: (
    step: ToolStep<Input, Output>,
    words: ToolWords,
  ) => ToolPreview | undefined;
  /**
   * The code a call runs, all of it: in the request while it waits, and in
   * its row afterwards, whether it asked or not. Never for a share's viewer.
   */
  code?: (step: ToolStep<Input, Output>) => ToolCode | undefined;
  /**
   * For a tool whose calls may need approval (`approval.ts`): the request in
   * the composer's tray while it waits, and the row it settles into once
   * answered. A background tool's call that ran without asking is one of the
   * activity rows (`isBackgroundTool`).
   */
  approval?: {
    /** The request, such as "Rewrite all 12 sections of your draft". */
    title: (step: ToolStep<Input, Output>, words: ToolWords) => string;
    /** What it changes or cannot undo, under the title. */
    description?: (
      step: ToolStep<Input, Output>,
      words: ToolWords,
    ) => string | undefined;
    /**
     * What exactly would run, in words: one entry per action (a title, a
     * quieter subtitle, and its arguments as label/value lines): the main
     * ones, or, for the request that waits for an answer (`full`), all of
     * them.
     */
    details?: (
      step: ToolStep<Input, Output>,
      words: ToolWords,
      full?: boolean,
    ) => ApprovalDetail[];
    /** The approve button. */
    approve: (words: ToolWords) => string;
    /**
     * The answered request's row once approved, when better than `label`
     * (which says what the call did): "Approved: …".
     */
    approved?: (step: ToolStep<Input, Output>, words: ToolWords) => string;
    /** The answered request's row once declined, or left unanswered. */
    declined: (step: ToolStep<Input, Output>, words: ToolWords) => string;
  };
}

export interface ToolCode {
  code: string;
  language: string;
}

export interface ToolLink {
  href: AppHref;
  label: string;
}

export interface ToolPreview {
  title: string;
  body?: string;
}

/** One action an approval would run (see `approval.details`). */
export interface ApprovalDetail {
  key: string;
  /** Such as "Create document". */
  title: string;
  /** Such as the app, "Google Docs". */
  subtitle?: string;
  /** Its arguments in words (`summarizeArguments`, `everyArgument`). */
  fields: ArgumentLine[];
  /** Arguments not shown. */
  more: number;
}

/**
 * A tool's wording for a viewer of a shared chat. Nobody there can act, so
 * an approval has no button: only the request and its outcome. Nothing
 * falls back to the owner's wording: a field left out shows nothing.
 */
export interface SharedToolPresentation<Input = unknown, Output = unknown> {
  label: (step: ToolStep<Input, Output>, words: ToolWords) => string;
  detail?: (
    step: ToolStep<Input, Output>,
    words: ToolWords,
  ) => string | undefined;
  preview?: (
    step: ToolStep<Input, Output>,
    words: ToolWords,
  ) => ToolPreview | undefined;
  approval?: {
    title: (step: ToolStep<Input, Output>, words: ToolWords) => string;
    description?: (
      step: ToolStep<Input, Output>,
      words: ToolWords,
    ) => string | undefined;
    details?: (
      step: ToolStep<Input, Output>,
      words: ToolWords,
    ) => ApprovalDetail[];
    approved?: (step: ToolStep<Input, Output>, words: ToolWords) => string;
    declined: (step: ToolStep<Input, Output>, words: ToolWords) => string;
  };
}

type Presentations = {
  [Name in ChatToolName]: ToolPresentation<
    ChatToolSchemas[Name]["input"],
    ChatToolSchemas[Name]["output"]
  > & {
    /** What a viewer of a shared chat reads (see the top of the file). */
    shared: SharedToolPresentation<
      SharedToolSchemas[Name]["input"],
      SharedToolSchemas[Name]["output"]
    >;
  };
};

/** "Europe/Berlin" -> "Berlin", "America/New_York" -> "New York". */
function placeOf(timeZone: string | undefined): string | undefined {
  if (!timeZone) {
    return;
  }
  const city = timeZone.split("/").at(-1) ?? timeZone;
  return city.replaceAll("_", " ");
}

/**
 * The wall-clock time of the tool's answer in its zone, in the viewer's
 * digits: "09:30" (24-hour, as the tool reports it). Falls back to the
 * tool's own text ("Monday, 14 December 2026, 09:30" -> "09:30"; newer ICU
 * data joins the date and time with " at ") if the instant or zone is
 * unusable.
 */
function clockOf(
  output: { iso: string; timeZone: string; local: string } | undefined,
  locale: Locale,
): string | undefined {
  if (!output) {
    return;
  }
  const instant = new Date(output.iso);
  if (!Number.isNaN(instant.getTime())) {
    try {
      return clockFormat(locale, output.timeZone).format(instant);
    } catch {
      // An unknown zone: the tool's own text below.
    }
  }
  return output.local.split(/, | at /).at(-1);
}

/**
 * An instant without its zone (a shared chat, where the zone was the
 * owner's own): "15:30 UTC", in the viewer's digits.
 */
function utcClockOf(
  iso: string | undefined,
  { t, locale }: ToolWords,
): string | undefined {
  const instant = iso ? new Date(iso) : null;
  if (!instant || Number.isNaN(instant.getTime())) {
    return;
  }
  const time = clockFormat(locale, "UTC").format(instant);
  return t("clockUtc", { time });
}

/** The viewer's words for tool sentences, in a component. */
export function useToolWords(): ToolWords {
  return { t: useTranslations("chat.tools"), locale: useLocale() };
}

/** A step's state as the messages' `select` argument. */
const stateArg = (state: ToolStepState) => ({ state });

// --- Connections ---------------------------------------------------------------

/**
 * Display names of the most used toolkits, for labels built from tool
 * slugs alone (the input streams before any output names the app).
 */
const TOOLKIT_NAMES: Record<string, string> = {
  airtable: "Airtable",
  asana: "Asana",
  bitbucket: "Bitbucket",
  calendly: "Calendly",
  clickup: "ClickUp",
  discord: "Discord",
  dropbox: "Dropbox",
  figma: "Figma",
  github: "GitHub",
  gitlab: "GitLab",
  gmail: "Gmail",
  googlecalendar: "Google Calendar",
  googledocs: "Google Docs",
  googledrive: "Google Drive",
  googlemeet: "Google Meet",
  googlesheets: "Google Sheets",
  googleslides: "Google Slides",
  googletasks: "Google Tasks",
  hackernews: "Hacker News",
  hubspot: "HubSpot",
  jira: "Jira",
  linear: "Linear",
  linkedin: "LinkedIn",
  microsoft_teams: "Microsoft Teams",
  notion: "Notion",
  one_drive: "OneDrive",
  outlook: "Outlook",
  reddit: "Reddit",
  salesforce: "Salesforce",
  shopify: "Shopify",
  slack: "Slack",
  stripe: "Stripe",
  todoist: "Todoist",
  trello: "Trello",
  twitter: "X",
  youtube: "YouTube",
  zoom: "Zoom",
};

/**
 * "GMAIL_SEND_EMAIL" -> "Gmail"; an unknown app by its first word (the
 * slug itself when it has none). Data, never translated.
 */
export function toolkitNameOfTool(toolSlug: string): string {
  const lower = toolSlug.toLowerCase();
  const known = Object.keys(TOOLKIT_NAMES)
    .filter((slug) => lower.startsWith(`${slug}_`))
    .sort((a, b) => b.length - a.length)[0];
  if (known) {
    return TOOLKIT_NAMES[known] ?? known;
  }
  const word = lower.split("_")[0] ?? "";
  return word ? word.charAt(0).toUpperCase() + word.slice(1) : toolSlug;
}

/** "GMAIL_SEND_EMAIL" -> "Send email". */
function actionOf(toolSlug: string): string {
  return humanizeToolSlug(toolSlug, toolkitNameOfTool(toolSlug));
}

/** The toolkit name of a toolkit slug, as far as labels know it. */
export function toolkitDisplayName(slug: string): string {
  return TOOLKIT_NAMES[slug.toLowerCase()] ?? toolkitNameOfTool(`${slug}_`);
}

/**
 * Names as one phrase in the viewer's language: "Gmail and Slack",
 * "Gmail, Slack and Notion" (each name once).
 */
export function listOf(names: readonly string[], locale: Locale): string {
  return listFormat(locale, { type: "conjunction" }).format([
    ...new Set(names),
  ]);
}

/** The actions of a multi-execute input that have a slug so far. */
function actionsOf(
  input:
    | Partial<Pick<ComposioMultiExecuteInput, "tools">>
    | { tools?: { tool_slug?: string; arguments?: unknown }[] }
    | undefined,
): { slug: string; action: string; app: string; arguments: unknown }[] {
  const tools = Array.isArray(input?.tools) ? input.tools : [];
  return tools.flatMap((tool) => {
    const slug = typeof tool?.tool_slug === "string" ? tool.tool_slug : "";
    return slug
      ? [
          {
            slug,
            action: actionOf(slug),
            app: toolkitNameOfTool(slug),
            arguments: tool?.arguments,
          },
        ]
      : [];
  });
}

/** A stored multi-execute output that says the outcome is not known. */
function isUnknownOutcome(output: unknown): boolean {
  return (output as { outcome?: unknown } | null)?.outcome === "unknown";
}

/** What a sandbox call did; its outcome may be unknown (a run that died). */
function codeLabel(
  { state, output }: { state: ToolStepState; output: unknown },
  { t }: ToolWords,
): string {
  return state === "done" && isUnknownOutcome(output)
    ? t("codeUnknown")
    : t("code", stateArg(state));
}

/** How many of a batch's actions failed, as a viewer of a share reads it. */
function sharedFailedCount(
  output: SharedMultiExecuteOutput | undefined,
): number {
  return output?.outcome === "done" ? output.failed : 0;
}

/** How many of a multi-execute's actions failed, from Composio's data. */
function failedCount(output: unknown): number {
  const data = output as { results?: unknown; error_count?: unknown } | null;
  if (typeof data?.error_count === "number") {
    return data.error_count;
  }
  if (!Array.isArray(data?.results)) {
    return 0;
  }
  return data.results.filter((result) => {
    const error = (result as { error?: unknown } | null)?.error;
    return error !== null && error !== undefined && error !== "";
  }).length;
}

/** The toolkits a search found, from Composio's data. */
function searchedToolkits(output: unknown): string[] {
  const data = output as {
    toolkit_connection_statuses?: unknown;
    results?: unknown;
  } | null;
  const slugs: string[] = [];
  if (Array.isArray(data?.toolkit_connection_statuses)) {
    for (const status of data.toolkit_connection_statuses) {
      const slug = (status as { toolkit?: unknown } | null)?.toolkit;
      if (typeof slug === "string" && slug) {
        slugs.push(slug);
      }
    }
  }
  if (slugs.length === 0 && Array.isArray(data?.results)) {
    for (const result of data.results) {
      const toolkits = (result as { toolkits?: unknown } | null)?.toolkits;
      if (Array.isArray(toolkits)) {
        slugs.push(
          ...toolkits.filter(
            (slug): slug is string => typeof slug === "string" && slug !== "",
          ),
        );
      }
    }
  }
  return slugs.map(toolkitDisplayName);
}

/** The apps a manage-connections call is about, by name. */
function connectionNames(
  input: { toolkits?: (string | undefined)[] } | undefined,
  output: { connections: ManagedConnection[] } | undefined,
  locale: Locale,
): string {
  if (output) {
    return listOf(
      output.connections.map((connection) => connection.name),
      locale,
    );
  }
  const slugs = (input?.toolkits ?? []).filter(
    (slug): slug is string => typeof slug === "string" && slug !== "",
  );
  return listOf(slugs.map(toolkitDisplayName), locale);
}

/** A multi-execute call in words, by how many actions it names. */
function runWords(
  input: Parameters<typeof actionsOf>[0],
  locale: Locale,
): { count: number; action: string; apps: string } {
  const actions = actionsOf(input);
  return {
    count: actions.length,
    action: actions[0]?.action ?? "",
    apps: listOf(
      actions.map((action) => action.app),
      locale,
    ),
  };
}

/** An approved `requestApproval`: "Approved: <the model's action>". */
function approvedAction(
  { state, input }: ToolStep<{ action: string }, unknown>,
  { t }: ToolWords,
): string {
  if (state === "error") {
    return t("approvedThenFailed");
  }
  return input?.action
    ? t("approvedAction", { action: input.action })
    : t("approved");
}

/** A declined `requestApproval`: "Declined: <the model's action>". */
function declinedAction(
  { input }: ToolStep<{ action: string }, unknown>,
  { t }: ToolWords,
): string {
  return input?.action
    ? t("declinedAction", { action: input.action })
    : t("declined");
}

/** A declined multi-execute, by how many actions it named. */
function runDeclined(
  input: Parameters<typeof actionsOf>[0],
  t: ToolTranslator,
  locale: Locale,
): string {
  const { count, action, apps } = runWords(input, locale);
  if (count === 1) {
    return t("runDeclinedOne", { action, apps });
  }
  return count > 1
    ? t("runDeclinedCount", { count, apps })
    : t("runDeclinedAny");
}

// --- The user's own servers ----------------------------------------------------

/** A server and its tool as sentences name them; the names are data. */
function serverWords(
  input: { server?: string | undefined; tool?: string | undefined } | undefined,
): { server: string; tool: string } | null {
  const server = input?.server?.trim();
  const tool = input?.tool?.trim();
  return server && tool
    ? { server: truncate(server, 60), tool: truncate(humanizeKey(tool), 80) }
    : null;
}

/** What a call to a server came to, in a sentence. */
function serverCallLabel(
  { state, input, output }: ToolStep<CallServerToolInput, CallServerToolOutput>,
  { t }: ToolWords,
): string {
  const words = serverWords(input);
  const outcome = state === "done" ? output?.outcome : undefined;
  const shown = outcome === "failed" ? "error" : state;
  if (!words) {
    return t("serverCallAny", stateArg(shown));
  }
  switch (outcome) {
    case "unknown":
      return t("serverUnknown", words);
    case "stopped":
      return t("serverStopped", words);
    case "needs-sign-in":
      return t("serverSignIn", { server: words.server });
    default:
      return t("serverCall", { ...stateArg(shown), ...words });
  }
}

function serverReadLabel(
  {
    state,
    input,
    output,
  }: ToolStep<ReadServerResourceInput, ReadServerResourceOutput>,
  { t }: ToolWords,
): string {
  const server = truncate(input?.server?.trim() ?? "", 60);
  const outcome = state === "done" ? output?.outcome : undefined;
  if (!server) {
    return t("serverCallAny", stateArg(state));
  }
  return outcome === "needs-sign-in"
    ? t("serverSignIn", { server })
    : t("serverRead", {
        ...stateArg(
          outcome !== undefined && outcome !== "done" ? "error" : state,
        ),
        server,
      });
}

/** The same call as a viewer of a share reads it: nothing about the server. */
const SHARED_SERVER: SharedToolPresentation<unknown, { worked: boolean }> = {
  label: ({ state, output }, { t }) =>
    t(
      "sharedServerCall",
      stateArg(state === "done" && output?.worked === false ? "error" : state),
    ),
  approval: {
    title: (_step, { t }) => t("sharedServerRequest"),
    declined: (_step, { t }) => t("sharedServerDeclined"),
  },
};

export const TOOL_PRESENTATION: Presentations = {
  getCurrentTime: {
    kind: "background",
    icon: ClockIcon,
    shared: {
      // Only a zone the model asked for is named; "the user's own" zone
      // never reaches a viewer (the output keeps just the instant).
      label: ({ state, input }, { t }) => {
        const place = placeOf(input?.timeZone);
        return place
          ? t("timeIn", { ...stateArg(state), place })
          : t("time", stateArg(state));
      },
      detail: ({ state, output }, words) => {
        if (state !== "done" || !output) {
          return;
        }
        const { timeZone, local } = output;
        return timeZone && local
          ? clockOf({ iso: output.iso, timeZone, local }, words.locale)
          : utcClockOf(output.iso, words);
      },
    },
    label: ({ state, input, output }, { t }) => {
      // No zone asked for: the user's own, said without a place, unless it
      // was unknown and the tool fell back to UTC.
      const zone =
        input?.timeZone ??
        (output?.userTimeZone === false ? output.timeZone : undefined);
      const place = placeOf(zone);
      return place
        ? t("timeIn", { ...stateArg(state), place })
        : t("time", stateArg(state));
    },
    detail: ({ state, output }, { locale }) =>
      state === "done" ? clockOf(output, locale) : undefined,
  },
  sendNoteToSelf: {
    kind: "foreground",
    icon: MailIcon,
    shared: {
      // The note went to the owner; a viewer reads that a note was
      // emailed, never to whom.
      label: ({ state }, { t }) => t("sharedNote", stateArg(state)),
      preview: ({ input }, { t }) =>
        input
          ? { title: input.subject || t("noSubject"), body: input.body }
          : undefined,
      approval: {
        title: (_step, { t }) => t("sharedNoteRequest"),
        declined: (_step, { t }) => t("noteDeclined"),
      },
    },
    label: ({ state }, { t }) => t("note", stateArg(state)),
    preview: ({ input }, { t }) =>
      input
        ? { title: input.subject || t("noSubject"), body: input.body }
        : undefined,
    approval: {
      title: (_step, { t }) => t("noteRequest"),
      approve: ({ t }) => t("sendNote"),
      declined: (_step, { t }) => t("noteDeclined"),
    },
  },
  requestApproval: {
    kind: "foreground",
    icon: ShieldCheckIcon,
    shared: {
      label: ({ state, input }, { t }) => {
        const action = input?.action;
        return action
          ? t("wentAheadWith", { ...stateArg(state), action })
          : t("wentAhead", stateArg(state));
      },
      approval: {
        title: ({ input }, { t }) => input?.action ?? t("sharedApprovalAsked"),
        description: ({ input }) => input?.details,
        approved: approvedAction,
        declined: declinedAction,
      },
    },
    // Shown only when it ran without asking (the `bypass` mode); a call that
    // asked is the approval card below. The action is the model's words.
    label: ({ state, input }, { t }) => {
      const action = input?.action;
      return action
        ? t("wentAheadWith", { ...stateArg(state), action })
        : t("wentAhead", stateArg(state));
    },
    approval: {
      title: ({ input }, { t }) => input?.action ?? t("approveThis"),
      description: ({ input }) => input?.details,
      approve: ({ t }) => t("approve"),
      approved: approvedAction,
      declined: declinedAction,
    },
  },
  searchWeb: {
    kind: "background",
    icon: SearchIcon,
    shared: {
      label: ({ state, input }, { t }) => {
        const query = input?.query?.trim();
        return query
          ? t("searchFor", { ...stateArg(state), query })
          : t("searchWeb", stateArg(state));
      },
      detail: ({ state, output }, { t }) =>
        state === "done" && output
          ? t("searchResults", { count: output.results.length })
          : undefined,
    },
    label: ({ state, input }, { t }) => {
      const query = input?.query?.trim();
      return query
        ? t("searchFor", { ...stateArg(state), query })
        : t("searchWeb", stateArg(state));
    },
    detail: ({ state, output }, { t }) =>
      state === "done" && output
        ? t("searchResults", { count: output.results.length })
        : undefined,
  },
  readWebPage: {
    kind: "background",
    icon: GlobeIcon,
    shared: {
      label: ({ state, input, output }, { t }) => {
        const raw = output?.url ?? input?.url;
        const site = raw ? siteOf(raw) : undefined;
        return site
          ? t("readSite", { ...stateArg(state), site })
          : t("readPage", stateArg(state));
      },
    },
    label: ({ state, input, output }, { t }) => {
      const raw = output?.url ?? input?.url;
      const site = raw ? siteOf(raw) : undefined;
      return site
        ? t("readSite", { ...stateArg(state), site })
        : t("readPage", stateArg(state));
    },
  },
  askUser: {
    kind: "foreground",
    icon: MessageCircleQuestionIcon,
    shared: {
      label: ({ state }, { t }) => t("sharedQuestions", stateArg(state)),
    },
    label: ({ state }, { t }) => t("questions", stateArg(state)),
  },
  COMPOSIO_SEARCH_TOOLS: {
    kind: "background",
    icon: SearchIcon,
    shared: {
      // No task descriptions: only the apps found.
      label: ({ state, output }, { t, locale }) => {
        const apps = (output?.toolkits ?? []).map(toolkitDisplayName);
        return state === "done" && apps.length > 0
          ? t("toolSearchFound", { apps: listOf(apps, locale) })
          : t("toolSearch", stateArg(state));
      },
    },
    label: ({ state, input, output }, { t, locale }) => {
      if (state === "done") {
        const apps = searchedToolkits(output);
        return apps.length > 0
          ? t("toolSearchFound", { apps: listOf(apps, locale) })
          : t("toolSearch", stateArg(state));
      }
      const queries = (input?.queries ?? []).flatMap((query) =>
        typeof query?.use_case === "string" && query.use_case
          ? [query.use_case]
          : [],
      );
      if (state === "running" && queries.length === 1 && queries[0]) {
        return t("toolSearchTask", { task: queries[0] });
      }
      return state === "running" && queries.length > 1
        ? t("toolSearchTasks", { count: queries.length })
        : t("toolSearch", stateArg(state));
    },
  },
  COMPOSIO_GET_TOOL_SCHEMAS: {
    kind: "background",
    icon: BookOpenIcon,
    shared: {
      label: ({ state, input }, { t }) => {
        const slugs = (input?.tool_slugs ?? []).filter(
          (slug): slug is string => typeof slug === "string" && slug !== "",
        );
        if (slugs.length === 1 && slugs[0]) {
          return t("toolSchemasOne", {
            ...stateArg(state),
            tool: actionOf(slugs[0]),
          });
        }
        return slugs.length > 1
          ? t("toolSchemasCount", { ...stateArg(state), count: slugs.length })
          : t("toolSchemas", stateArg(state));
      },
    },
    label: ({ state, input }, { t }) => {
      const slugs = (input?.tool_slugs ?? []).filter(
        (slug): slug is string => typeof slug === "string" && slug !== "",
      );
      if (slugs.length === 1 && slugs[0]) {
        return t("toolSchemasOne", {
          ...stateArg(state),
          tool: actionOf(slugs[0]),
        });
      }
      return slugs.length > 1
        ? t("toolSchemasCount", { ...stateArg(state), count: slugs.length })
        : t("toolSchemas", stateArg(state));
    },
  },
  COMPOSIO_MANAGE_CONNECTIONS: {
    // In a message it is the Connect card (`connect-card.tsx`); this label
    // is for a call that failed or was cut off before it answered.
    kind: "foreground",
    icon: PlugIcon,
    shared: {
      // The Connect card, read-only (`connect-card.tsx`); this label is for
      // a call that failed or was cut off. Never "your apps".
      label: ({ state, input, output }, { t, locale }) => {
        const apps = connectionNames(input, output, locale);
        if (state === "done" && output) {
          const waiting = output.connections.filter(
            (connection) => connection.status === "needs-connection",
          );
          if (waiting.length > 0) {
            return t("connectionNeeded", {
              count: waiting.length,
              apps: listOf(
                waiting.map((connection) => connection.name),
                locale,
              ),
            });
          }
        }
        return apps
          ? t("connectionCheck", { ...stateArg(state), apps })
          : t("sharedConnectionCheck", stateArg(state));
      },
    },
    label: ({ state, input, output }, { t, locale }) => {
      const apps = connectionNames(input, output, locale);
      if (state !== "done" || !output) {
        return apps
          ? t("connectionCheck", { ...stateArg(state), apps })
          : t("connectionCheckYours", stateArg(state));
      }
      const waiting = output.connections.filter(
        (connection) => connection.status === "needs-connection",
      );
      if (waiting.length > 0) {
        return t("connectionNeeded", {
          count: waiting.length,
          apps: listOf(
            waiting.map((connection) => connection.name),
            locale,
          ),
        });
      }
      if (
        output.connections.length > 0 &&
        output.connections.every(
          (connection) => connection.status === "connected",
        )
      ) {
        return t("connectionDone", { apps });
      }
      return apps
        ? t("connectionCheck", { ...stateArg(state), apps })
        : t("connectionCheckYours", stateArg(state));
    },
  },
  COMPOSIO_MULTI_EXECUTE_TOOL: {
    kind: "background",
    icon: ZapIcon,
    shared: {
      // The actions and their apps, never their arguments or results.
      label: ({ state, input, output }, { t, locale }) => {
        const { count, action, apps } = runWords(input, locale);
        if (state === "done" && output?.outcome === "unknown") {
          if (count === 1) {
            return t("runUnknownOne", { action, apps });
          }
          return count > 1
            ? t("runUnknownCount", { count, apps })
            : t("runUnknownAny");
        }
        if (count === 1) {
          return t("runOne", { ...stateArg(state), action, apps });
        }
        return count > 1
          ? t("runCount", { ...stateArg(state), count, apps })
          : t("runAny", stateArg(state));
      },
      detail: ({ state, output }, { t }) => {
        const failed = sharedFailedCount(output);
        return state === "done" && failed > 0
          ? t("failedCount", { count: failed })
          : undefined;
      },
      approval: {
        title: ({ input }, { t, locale }) => {
          const { count, action, apps } = runWords(input, locale);
          if (count === 1) {
            return t("runRequestOne", { action, apps });
          }
          return count > 1
            ? t("runRequestCount", { count, apps })
            : t("runRequestAny");
        },
        details: ({ input }) =>
          actionsOf(input).map((action, index) => ({
            key: `${index}:${action.slug}`,
            title: action.action,
            subtitle: action.app,
            fields: [],
            more: 0,
          })),
        declined: ({ input }, { t, locale }) => runDeclined(input, t, locale),
      },
    },
    label: ({ state, input, output }, { t, locale }) => {
      const { count, action, apps } = runWords(input, locale);
      if (state === "done" && isUnknownOutcome(output)) {
        if (count === 1) {
          return t("runUnknownOne", { action, apps });
        }
        return count > 1
          ? t("runUnknownCount", { count, apps })
          : t("runUnknownAny");
      }
      if (count === 1) {
        return t("runOne", { ...stateArg(state), action, apps });
      }
      return count > 1
        ? t("runCount", { ...stateArg(state), count, apps })
        : t("runAny", stateArg(state));
    },
    detail: ({ state, output }, { t }) => {
      if (state !== "done" || isUnknownOutcome(output)) {
        return;
      }
      const failed = failedCount(output);
      return failed > 0 ? t("failedCount", { count: failed }) : undefined;
    },
    approval: {
      title: ({ input }, { t, locale }) => {
        const { count, action, apps } = runWords(input, locale);
        if (count === 1) {
          return t("runRequestOne", { action, apps });
        }
        return count > 1
          ? t("runRequestCount", { count, apps })
          : t("runRequestAny");
      },
      // Each action with its app and arguments, in words. The model's
      // own rationale (`thought`) is left out: the card shows what would
      // run, not what the model says about it.
      details: ({ input }, words, full = false) =>
        actionsOf(input).map((action, index) => {
          const { lines, more } = full
            ? { lines: everyArgument(action.arguments, words), more: 0 }
            : summarizeArguments(action.arguments, words, { maxLines: 5 });
          return {
            key: `${index}:${action.slug}`,
            title: action.action,
            subtitle: action.app,
            fields: lines,
            more,
          };
        }),
      approve: ({ t }) => t("run"),
      declined: ({ input }, { t, locale }) => runDeclined(input, t, locale),
    },
  },
  COMPOSIO_REMOTE_WORKBENCH: {
    kind: "foreground",
    icon: CodeIcon,
    code: ({ input }) =>
      input?.code_to_execute
        ? { code: input.code_to_execute, language: "python" }
        : undefined,
    label: codeLabel,
    approval: {
      title: (_step, { t }) => t("codeRequest"),
      approve: ({ t }) => t("run"),
      declined: (_step, { t }) => t("codeDeclined"),
    },
    shared: {
      label: codeLabel,
      approval: {
        title: (_step, { t }) => t("codeRequest"),
        declined: (_step, { t }) => t("codeDeclined"),
      },
    },
  },
  COMPOSIO_REMOTE_BASH_TOOL: {
    kind: "foreground",
    icon: TerminalIcon,
    code: ({ input }) =>
      input?.command ? { code: input.command, language: "bash" } : undefined,
    label: codeLabel,
    approval: {
      title: (_step, { t }) => t("codeRequest"),
      approve: ({ t }) => t("run"),
      declined: (_step, { t }) => t("codeDeclined"),
    },
    shared: {
      label: codeLabel,
      approval: {
        title: (_step, { t }) => t("codeRequest"),
        declined: (_step, { t }) => t("codeDeclined"),
      },
    },
  },
  // The file itself shows in the answer's text, where the model put it. Its
  // name is the owner's: a viewer reads only that a file was saved.
  saveFile: {
    kind: "background",
    icon: FileDownIcon,
    label: ({ state, input, output }, { t }) => {
      const name = output?.name ?? input?.name?.trim();
      return name
        ? t("saveFileNamed", { ...stateArg(state), name })
        : t("saveFile", stateArg(state));
    },
    shared: { label: ({ state }, { t }) => t("saveFile", stateArg(state)) },
  },
  // Memory: a side effect the user must see. The entry's text is stored
  // data, shown as written and never translated. Once answered, the card
  // shows the entry and a one-word outcome.
  saveMemory: {
    kind: "foreground",
    icon: BrainIcon,
    label: ({ state, input }, { t }) =>
      input?.replaces
        ? t("memoryUpdate", stateArg(state))
        : t("memorySave", stateArg(state)),
    preview: ({ input }) =>
      input?.content ? { title: input.content } : undefined,
    link: manageMemory,
    approval: {
      // The card shows the entry through `preview`, like a note's text.
      title: ({ input }, { t }) =>
        input?.replaces ? t("memoryUpdateRequest") : t("memorySaveRequest"),
      approve: ({ t }) => t("memorySaveApprove"),
      declined: (_step, { t }) => t("memorySaveDeclined"),
    },
    shared: {
      // Nothing of the entry: a memory is about the owner. No link: the
      // viewer's memory page is not this chat's.
      label: ({ state, output }, { t }) =>
        state === "done" && output?.replaced
          ? t("memoryUpdate", stateArg(state))
          : t("memorySave", stateArg(state)),
      approval: {
        title: (_step, { t }) => t("memorySaveRequest"),
        declined: (_step, { t }) => t("memorySaveDeclined"),
      },
    },
  },
  deleteMemory: {
    kind: "foreground",
    icon: BrainIcon,
    label: ({ state }, { t }) => t("memoryRemove", stateArg(state)),
    preview: ({ state, output }) =>
      state === "done" && output ? { title: output.content } : undefined,
    link: manageMemory,
    approval: {
      // The input names the entry by id only. The request card shows the
      // entry's text as the server has it for the viewer's own id
      // (`MemoryEntryPreview`), never words from the model; once the call
      // ran, the answer card shows it from the output.
      title: (_step, { t }) => t("memoryRemoveRequest"),
      approve: ({ t }) => t("memoryRemoveApprove"),
      declined: (_step, { t }) => t("memoryRemoveDeclined"),
    },
    shared: {
      label: ({ state }, { t }) => t("memoryRemove", stateArg(state)),
      approval: {
        title: (_step, { t }) => t("memoryRemoveRequest"),
        declined: (_step, { t }) => t("memoryRemoveDeclined"),
      },
    },
  },
  findServerTools: {
    kind: "background",
    icon: SearchIcon,
    label: ({ state }, { t }) => t("serverFind", stateArg(state)),
    shared: {
      label: ({ state }, { t }) => t("sharedServerFind", stateArg(state)),
    },
  },
  callServerTool: {
    kind: "background",
    icon: ServerIcon,
    label: serverCallLabel,
    approval: {
      title: ({ input }, { t }) => {
        const words = serverWords(input);
        return words ? t("serverRequest", words) : t("approveThis");
      },
      // All of it that fits: what is not shown here leaves the app unseen.
      details: ({ input }, words) => {
        const { lines, more } = summarizeArguments(input?.arguments, words, {
          maxLines: 20,
          maxValue: 1000,
        });
        return [{ key: "call", title: input?.tool ?? "", fields: lines, more }];
      },
      approve: ({ t }) => t("run"),
      declined: ({ input }, { t }) => {
        const words = serverWords(input);
        return words ? t("serverDeclined", words) : t("declined");
      },
    },
    shared: SHARED_SERVER,
  },
  readServerResource: {
    kind: "background",
    icon: ServerIcon,
    label: serverReadLabel,
    approval: {
      title: ({ input }, { t }) =>
        input?.server
          ? t("serverReadRequest", { server: truncate(input.server, 60) })
          : t("approveThis"),
      details: ({ input }, { t }) => [
        {
          key: "read",
          title: "",
          fields: input?.uri
            ? [{ key: "uri", label: t("serverAddress"), value: input.uri }]
            : [],
          more: 0,
        },
      ],
      approve: ({ t }) => t("approve"),
      declined: ({ input }, { t }) =>
        input?.server
          ? t("serverReadDeclined", { server: truncate(input.server, 60) })
          : t("declined"),
    },
    shared: SHARED_SERVER,
  },
};

/** The way from a finished memory call to the user's memory page. */
function manageMemory(
  { state }: { state: ToolStepState },
  { t }: ToolWords,
): ToolLink | undefined {
  return state === "done"
    ? { href: "/settings/memory", label: t("memoryManage") }
    : undefined;
}

/** A tool the app does not know (an old message, a dynamic tool). */
const UNKNOWN: ToolPresentation = {
  kind: "background",
  icon: WrenchIcon,
  label: ({ state }, { t }) => t("unknown", stateArg(state)),
};

type AnyPresentation = ToolPresentation & { shared: SharedToolPresentation };

/**
 * How tool `name` appears to `audience`. A shared viewer gets the tool's
 * `shared` wording only (its kind and icon are the owner's).
 */
export function presentationOf(
  name: string,
  audience: ChatAudience = "owner",
): ToolPresentation {
  const entry = (
    TOOL_PRESENTATION as Record<string, AnyPresentation | undefined>
  )[name];
  if (!entry) {
    return UNKNOWN;
  }
  if (audience === "owner") {
    return entry;
  }
  const { shared } = entry;
  return {
    kind: entry.kind,
    icon: entry.icon,
    label: shared.label,
    detail: shared.detail,
    preview: shared.preview,
    approval: shared.approval
      ? {
          ...shared.approval,
          approve: entry.approval?.approve ?? (({ t }) => t("approve")),
        }
      : undefined,
  };
}

/** A tool part's name: `tool-<name>`, or a dynamic tool's own name. */
export function toolNameOf(part: { type: string; toolName?: string }): string {
  if (part.type === "dynamic-tool") {
    return part.toolName ?? "";
  }
  return part.type.startsWith("tool-") ? part.type.slice(5) : part.type;
}

/** The state of a tool part for its presentation. */
export function stepStateOf(part: {
  state: string;
  approval?: { approved?: boolean };
}): ToolStepState {
  switch (part.state) {
    case "output-available":
      return "done";
    case "output-error":
    case "output-denied":
      return "error";
    case "approval-responded":
      return part.approval?.approved === false ? "error" : "running";
    default:
      return "running";
  }
}

/**
 * Whether a tool part folds into the activity block. A background tool
 * whose call went through approval (`COMPOSIO_MULTI_EXECUTE_TOOL` with a
 * write, in the `ask` mode) is shown as its approval card instead: waiting,
 * approved or declined.
 */
export function isBackgroundTool(part: {
  type: string;
  toolName?: string;
  state?: string;
  approval?: unknown;
}): boolean {
  return (
    presentationOf(toolNameOf(part)).kind === "background" &&
    !wentThroughApproval(part)
  );
}

/**
 * The call asked for approval: it waits, or was approved or declined. A
 * call of an approval tool that ran without asking (the `bypass` mode) is
 * an ordinary tool card, never an answered approval.
 */
export function wentThroughApproval(part: {
  state?: string;
  approval?: unknown;
}): boolean {
  return (
    part.approval !== undefined ||
    part.state === "approval-requested" ||
    part.state === "approval-responded" ||
    part.state === "output-denied"
  );
}
