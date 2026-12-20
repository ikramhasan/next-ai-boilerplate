"use client";

import { useEffect, useEffectEvent } from "react";
import type { AdminMessages, SessionFacts } from "@/lib/chat-ui/session-facts";
import type { ChatBody, SyncChat } from "@/lib/sync/protocol";
import { useChatApp } from "./chat-app-provider";

/*
 * Where a hard load's server render hands its data to the client state:
 * each renders nothing and passes its props on once mounted (the engine
 * never runs on the server, so nothing here changes the hydrated HTML).
 */

/** The sidebar's first rows, shown before the replica's first pull. */
export function ListSeedSink({ chats }: { chats: SyncChat[] }) {
  const { sync } = useChatApp();
  useEffect(() => {
    sync.seed(chats);
  }, [sync, chats]);
  return null;
}

/** The chat page's copy of its chat. */
export function ChatBodySink({ body }: { body: ChatBody }) {
  const app = useChatApp();
  const receive = useEffectEvent((next: ChatBody) => app.receiveSeedBody(next));
  useEffect(() => {
    receive(body);
  }, [body]);
  return null;
}

export function SessionFactsSink({ facts }: { facts: SessionFacts }) {
  const { facts: store } = useChatApp();
  useEffect(() => {
    store.receive(facts);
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
