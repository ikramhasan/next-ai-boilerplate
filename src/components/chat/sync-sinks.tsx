"use client";

import { useEffect } from "react";
import { identifyAnalyticsUser } from "@/lib/analytics/browser";
import type { AdminMessages, SessionFacts } from "@/lib/chat-ui/session-facts";
import { useChatApp } from "./chat-app-provider";

/*
 * Where a hard load's server render hands the session facts to the client
 * state: each renders nothing and passes its props on once mounted. (The
 * conversation list and the chat page's conversation render on the server
 * themselves and seed the replica from there: `ConversationListContainer`,
 * `ServerChatScreen`.)
 */

export function SessionFactsSink({ facts }: { facts: SessionFacts }) {
  const { facts: store } = useChatApp();
  useEffect(() => {
    store.receive(facts);
    identifyAnalyticsUser(facts.userId);
  }, [store, facts]);
  return null;
}

/** Admin text for an admin's chat screen; rendered by the server for admins only. */
export function AdminMessagesSink({ messages }: { messages: AdminMessages }) {
  const { facts } = useChatApp();
  useEffect(() => {
    facts.receiveAdminMessages(messages);
  }, [facts, messages]);
  return null;
}
