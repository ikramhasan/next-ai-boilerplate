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
 * what it did in a sentence built from its typed input and output.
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

export interface ToolPresentation<Input = unknown, Output = unknown> {
  kind: ToolKind;
  icon: LucideIcon;
  /** One sentence for the step, such as "Checked the time in Berlin". */
  label: (step: ToolStep<Input, Output>) => string;
  /** An optional short fact after the label, such as "09:30". */
  detail?: (step: ToolStep<Input, Output>) => string | undefined;
  /** What a foreground card shows of the call, in words: a title and body. */
  preview?: (step: ToolStep<Input, Output>) => ToolPreview | undefined;
  /**
   * For a tool registered with `needsApproval`: the request card (the
   * questionnaire's surface, like a question) and, once answered, the answer
   * card's line under the request.
   */
  approval?: {
    /** The request, such as "Rewrite all 12 sections of your draft". */
    title: (step: ToolStep<Input, Output>) => string;
    /** What it changes or cannot undo, under the title. */
    description?: (step: ToolStep<Input, Output>) => string | undefined;
    /** The approve button. */
    approve: string;
    /** The outcome, such as "Approved", "Declined" or "Sent to …". */
    outcome: (step: ToolStep<Input, Output> & { declined: boolean }) => string;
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
 * "Monday, 14 December 2026, 09:30" -> "09:30". Newer ICU data joins the
 * date and time with " at " instead of ", ".
 */
function clockOf(local: string | undefined): string | undefined {
  return local?.split(/, | at /).at(-1);
}

/** A search query in quotes, or nothing while it streams in. */
function quoted(query: string | undefined): string {
  const trimmed = query?.trim();
  return trimmed ? ` for “${trimmed}”` : "";
}

export const TOOL_PRESENTATION: Presentations = {
  getCurrentTime: {
    kind: "background",
    icon: ClockIcon,
    label: ({ state, input, output }) => {
      // No zone asked for: the user's own, said without a place, unless it
      // was unknown and the tool fell back to UTC.
      const zone =
        input?.timeZone ??
        (output?.userTimeZone === false ? output.timeZone : undefined);
      const place = placeOf(zone);
      const where = place ? ` in ${place}` : "";
      if (state === "error") {
        return `Couldn't check the time${where}`;
      }
      return `${state === "done" ? "Checked" : "Checking"} the time${where}`;
    },
    detail: ({ state, output }) =>
      state === "done" ? clockOf(output?.local) : undefined,
  },
  sendNoteToSelf: {
    kind: "foreground",
    icon: MailIcon,
    label: ({ state }) => {
      if (state === "error") {
        return "Couldn't send the note";
      }
      return state === "done"
        ? "Sent a note to your email"
        : "Sending the note";
    },
    preview: ({ input }) =>
      input
        ? { title: input.subject || "(no subject)", body: input.body }
        : undefined,
    approval: {
      title: () => "Email you this note?",
      approve: "Send note",
      outcome: ({ declined, state, input, output }) => {
        if (declined) {
          return "Declined";
        }
        if (state === "error") {
          return "Couldn't send it";
        }
        const subject = input?.subject ? `“${input.subject}” ` : "";
        return state === "done" && output
          ? `Sent ${subject}to ${output.to}`
          : "Sending…";
      },
    },
  },
  requestApproval: {
    kind: "foreground",
    icon: ShieldCheckIcon,
    label: ({ input }) => input?.action ?? "Asking for your approval",
    approval: {
      title: ({ input }) => input?.action ?? "Approve this?",
      description: ({ input }) => input?.details,
      approve: "Approve",
      outcome: ({ declined, state }) => {
        if (declined) {
          return "Declined";
        }
        return state === "error" ? "Approved, then it failed" : "Approved";
      },
    },
  },
  searchWeb: {
    kind: "background",
    icon: SearchIcon,
    label: ({ state, input }) => {
      const what = quoted(input?.query);
      if (state === "error") {
        return `Couldn't search${what || " the web"}`;
      }
      if (!what) {
        return state === "done" ? "Searched the web" : "Searching the web";
      }
      return `${state === "done" ? "Searched" : "Searching"}${what}`;
    },
    detail: ({ state, output }) => {
      if (state !== "done" || !output) {
        return;
      }
      const count = output.results.length;
      if (count === 0) {
        return "No results";
      }
      return count === 1 ? "1 result" : `${count} results`;
    },
  },
  readWebPage: {
    kind: "background",
    icon: GlobeIcon,
    label: ({ state, input, output }) => {
      const raw = output?.url ?? input?.url;
      const site = raw ? siteOf(raw) : undefined;
      if (state === "error") {
        return site ? `Couldn't read ${site}` : "Couldn't read the page";
      }
      if (!site) {
        return state === "done" ? "Read a page" : "Reading a page";
      }
      return `${state === "done" ? "Read" : "Reading"} ${site}`;
    },
  },
  askUser: {
    kind: "foreground",
    icon: MessageCircleQuestionIcon,
    label: ({ state }) =>
      state === "running" ? "Writing questions" : "Asked you",
  },
};

/** A tool the app does not know (an old message, a dynamic tool). */
const UNKNOWN: ToolPresentation = {
  kind: "background",
  icon: WrenchIcon,
  label: ({ state }) => {
    if (state === "error") {
      return "A tool failed";
    }
    return state === "done" ? "Used a tool" : "Using a tool";
  },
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
