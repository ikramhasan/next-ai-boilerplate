/**
 * The hook a run waits on while a server's question is with the user. Pure:
 * the workflow imports it. The token is no secret: only `answerRequest`
 * resumes it, after checking whose call it is.
 */
export const inputHookToken = (toolCallId: string) => `mcp-input:${toolCallId}`;
