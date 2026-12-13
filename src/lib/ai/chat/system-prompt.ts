import type { SystemModelMessage } from "ai";

/*
 * The chat's system prompt.
 *
 * Keep it byte-for-byte stable: it and the tool list are the start of every
 * request, so any change (a date, the user's name, a feature flag) breaks
 * the prompt cache for every chat, and current Claude models bind their
 * thinking blocks to the exact conversation prefix. Put per-request facts in
 * the user's turn or behind a tool (like `getCurrentTime`), never here.
 */
export const SYSTEM_PROMPT = `You are Claude, a helpful assistant in a chat app.

Answer clearly and directly. Use Markdown when it helps: headings for long answers, lists, tables, and fenced code blocks with a language tag. Keep short answers short.

You do not know the current date or time. When a question depends on it, call the getCurrentTime tool instead of guessing.

The sendNoteToSelf tool emails a note to the signed-in user's own address. Use it only when the user asks you to send, email or remind them of something. The user approves each note before it is sent.`;

/**
 * The system message with a cache breakpoint: Anthropic caches the tool list
 * and this prompt together, so every chat of every user reuses it.
 */
export const SYSTEM_INSTRUCTIONS: SystemModelMessage = {
  role: "system",
  content: SYSTEM_PROMPT,
  providerOptions: {
    anthropic: { cacheControl: { type: "ephemeral" } },
  },
};
