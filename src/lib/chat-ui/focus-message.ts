/*
 * Opening a chat at a message (a search result): `/chat/<id>?m=<messageId>`.
 * The chat scrolls to the message when it is on the branch on screen,
 * highlights it briefly, and drops the parameter from the URL.
 */

import type { Route } from "next";

export const FOCUS_MESSAGE_PARAM = "m";

export function chatHref(chatId: string, messageId?: string): Route {
  return (
    messageId
      ? `/chat/${chatId}?${new URLSearchParams({ [FOCUS_MESSAGE_PARAM]: messageId })}`
      : `/chat/${chatId}`
  ) as Route;
}
