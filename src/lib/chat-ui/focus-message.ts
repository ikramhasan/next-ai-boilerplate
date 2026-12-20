/*
 * Opening a chat at a message (a search result): `/chat/<id>?m=<messageId>`.
 * The chat scrolls to the message when it is on the branch on screen,
 * highlights it briefly, and drops the parameter from the URL.
 */

export const FOCUS_MESSAGE_PARAM = "m";
