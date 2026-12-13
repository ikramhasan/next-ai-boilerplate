/*
 * The chat's start hook. `start(chatTurn, ..., { hook: { token } })` makes
 * it the one-active-run-per-chat guard (a second start for the same chat
 * fails with HookConflictError), and the run listens on it for control
 * messages: the stop route resumes it to stop the run. Pure.
 */

export function chatHookToken(chatId: string): string {
  return `chat:${chatId}`;
}

export type ChatControl = { type: "stop"; runId: string };
