import {
  ClockIcon,
  GlobeIcon,
  type LucideIcon,
  MailIcon,
  MessageCircleQuestionIcon,
  SearchIcon,
  ShieldCheckIcon,
  WrenchIcon,
} from "lucide-react";
import { useLocale, useTranslations } from "next-intl";
import { intlLocale, type Locale } from "@/i18n/config";
import type { ChatToolName, ChatToolSchemas } from "@/lib/ai/tools/schemas";
import { siteOf } from "@/lib/ai/tools/web-urls";

/*
 * How each tool appears in a message. Every tool in `TOOL_NAMES` must have
 * an entry (the type below is keyed by tool name, so a new tool does not
 * compile without one).
 *
 * - `background`: work the model does on its own (reading the time, a
 *   search). It folds into the message's "Thought for …" block as one quiet
 *   line, in order with the thinking around it.
 * - `foreground`: the user takes part or must see it happen (a question, an
 *   approval, a side effect). It stays in the message as its own card.
 *
 * No tool ever shows its raw input or output (JSON) to the user: a tool says
 * what it did in a sentence built from its typed input and output, in the
 * viewer's language (`chat.tools` in the messages, through `ToolWords`).
 */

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
  /** What a foreground card shows of the call, in words: a title and body. */
  preview?: (
    step: ToolStep<Input, Output>,
    words: ToolWords,
  ) => ToolPreview | undefined;
  /**
   * For a tool registered with `needsApproval`: the request card (the
   * questionnaire's surface, like a question) and, once answered, the answer
   * card's line under the request.
   */
  approval?: {
    /** The request, such as "Rewrite all 12 sections of your draft". */
    title: (step: ToolStep<Input, Output>, words: ToolWords) => string;
    /** What it changes or cannot undo, under the title. */
    description?: (step: ToolStep<Input, Output>) => string | undefined;
    /** The approve button. */
    approve: (words: ToolWords) => string;
    /** The outcome, such as "Approved", "Declined" or "Sent to …". */
    outcome: (
      step: ToolStep<Input, Output> & { declined: boolean },
      words: ToolWords,
    ) => string;
  };
}

export interface ToolPreview {
  title: string;
  body?: string;
}

type Presentations = {
  [Name in ChatToolName]: ToolPresentation<
    ChatToolSchemas[Name]["input"],
    ChatToolSchemas[Name]["output"]
  >;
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
      return new Intl.DateTimeFormat(intlLocale(locale), {
        hour: "2-digit",
        minute: "2-digit",
        hourCycle: "h23",
        timeZone: output.timeZone,
      }).format(instant);
    } catch {
      // An unknown zone: the tool's own text below.
    }
  }
  return output.local.split(/, | at /).at(-1);
}

/** The viewer's words for tool sentences, in a component. */
export function useToolWords(): ToolWords {
  return { t: useTranslations("chat.tools"), locale: useLocale() };
}

/** A step's state as the messages' `select` argument. */
const stateArg = (state: ToolStepState) => ({ state });

export const TOOL_PRESENTATION: Presentations = {
  getCurrentTime: {
    kind: "background",
    icon: ClockIcon,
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
    label: ({ state }, { t }) => t("note", stateArg(state)),
    preview: ({ input }, { t }) =>
      input
        ? { title: input.subject || t("noSubject"), body: input.body }
        : undefined,
    approval: {
      title: (_step, { t }) => t("noteRequest"),
      approve: ({ t }) => t("sendNote"),
      outcome: ({ declined, state, input, output }, { t }) => {
        if (declined) {
          return t("declined");
        }
        if (state === "error") {
          return t("noteFailed");
        }
        if (!(state === "done" && output)) {
          return t("sending");
        }
        return input?.subject
          ? t("noteSent", { subject: input.subject, to: output.to })
          : t("noteSentNoSubject", { to: output.to });
      },
    },
  },
  requestApproval: {
    kind: "foreground",
    icon: ShieldCheckIcon,
    label: ({ input }, { t }) => input?.action ?? t("askingApproval"),
    approval: {
      title: ({ input }, { t }) => input?.action ?? t("approveThis"),
      description: ({ input }) => input?.details,
      approve: ({ t }) => t("approve"),
      outcome: ({ declined, state }, { t }) => {
        if (declined) {
          return t("declined");
        }
        return state === "error" ? t("approvedThenFailed") : t("approved");
      },
    },
  },
  searchWeb: {
    kind: "background",
    icon: SearchIcon,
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
    label: ({ state }, { t }) => t("questions", stateArg(state)),
  },
};

/** A tool the app does not know (an old message, a dynamic tool). */
const UNKNOWN: ToolPresentation = {
  kind: "background",
  icon: WrenchIcon,
  label: ({ state }, { t }) => t("unknown", stateArg(state)),
};

export function presentationOf(name: string): ToolPresentation {
  return (
    (TOOL_PRESENTATION as Record<string, ToolPresentation | undefined>)[name] ??
    UNKNOWN
  );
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

export function isBackgroundTool(part: {
  type: string;
  toolName?: string;
}): boolean {
  return presentationOf(toolNameOf(part)).kind === "background";
}
