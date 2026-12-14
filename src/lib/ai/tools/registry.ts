import { tool } from "ai";
import { getCurrentTimeStep } from "./current-time";
import { requestApprovalStep } from "./request-approval";
import {
  askUserInput,
  askUserOutput,
  type ChatToolName,
  currentTimeInput,
  currentTimeOutput,
  requestApprovalInput,
  requestApprovalOutput,
  sendNoteInput,
  sendNoteOutput,
} from "./schemas";
import { sendNoteToSelfStep } from "./send-note";

/*
 * The tools the chat model can call. Each `execute` is a durable step (see
 * `run-tool.ts`). The names, descriptions and schemas are sent with every
 * request and are part of the cached prefix: keep them stable.
 */
export const chatTools = {
  getCurrentTime: tool({
    description:
      "Get the current date and time. Leave out timeZone for the user's own time zone (if userTimeZone in the result is false, their zone is unknown and the time is in UTC). Pass an IANA time zone for the time somewhere else. Use it whenever the answer depends on today's date or the time.",
    inputSchema: currentTimeInput,
    outputSchema: currentTimeOutput,
    execute: getCurrentTimeStep,
  }),
  sendNoteToSelf: tool({
    description:
      "Email a short note to the signed-in user's own address. Only when the user asks to be sent, emailed or reminded of something. The user approves each note before it is sent.",
    inputSchema: sendNoteInput,
    outputSchema: sendNoteOutput,
    needsApproval: true,
    execute: sendNoteToSelfStep,
  }),
  requestApproval: tool({
    description:
      "Ask the user to approve before you do something significant that no other tool asks about: an irreversible change, acting on their behalf, or long or costly work. Say exactly what you will do and what it changes or cannot undo. Do not use it before a tool that asks for approval itself. If the user declines, do not do it.",
    inputSchema: requestApprovalInput,
    outputSchema: requestApprovalOutput,
    needsApproval: true,
    execute: requestApprovalStep,
  }),
  // No `execute`: the run pauses on the call and the user's answers become
  // its output in the next request (`src/lib/ai/chat/questions.ts`).
  askUser: tool({
    description:
      "Ask the user one to four questions and wait for their answers. Use it only when the answer changes what you will do next and you cannot reasonably assume it; prefer choices over typed answers. Never ask for passwords, secrets or payment details. The user may skip any question.",
    inputSchema: askUserInput,
    outputSchema: askUserOutput,
  }),
  // Every name in `TOOL_NAMES` and nothing else: the UI's message type and
  // each tool's presentation (`src/components/chat/tool-presentation.ts`)
  // are keyed by it.
} satisfies Record<ChatToolName, unknown>;
