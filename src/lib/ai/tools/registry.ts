import { tool } from "ai";
import { getCurrentTimeStep } from "./current-time";
import {
  currentTimeInput,
  currentTimeOutput,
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
      "Get the current date and time in an IANA time zone. Use it whenever the answer depends on today's date or the time.",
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
};
