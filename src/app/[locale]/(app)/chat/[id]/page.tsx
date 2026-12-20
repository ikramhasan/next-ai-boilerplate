import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { getTranslations } from "next-intl/server";
import { Suspense } from "react";
import { ChatArea } from "@/components/chat/chat-area";
import { ChatPageSkeleton } from "@/components/chat/chat-page-skeleton";
import { chatPageTitles } from "@/components/chat/chat-page-titles";
import { ChatBodySink } from "@/components/chat/sync-sinks";
import { env } from "@/env";
import { requireUser } from "@/lib/auth/session";
import { loadChatBody } from "@/lib/sync/server/body";

export async function generateMetadata(): Promise<Metadata> {
  const t = await getTranslations("metadata");
  return { title: t("chat") };
}

/*
 * One conversation. The chat area is the static shell and renders from the
 * browser's local replica (at once when the chat is on the device); the
 * request-time part checks the session and seeds the replica with the chat
 * as the server has it. Someone else's chat is a not-found, exactly like a
 * missing one.
 */
export default async function ChatPage({
  params,
}: PageProps<"/[locale]/chat/[id]">) {
  return (
    <>
      <Suspense fallback={<ChatPageSkeleton mock={env.AI_MOCK} />}>
        <ChatArea titles={await chatPageTitles()} />
      </Suspense>
      <Suspense fallback={null}>
        <ChatSeed params={params} />
      </Suspense>
    </>
  );
}

async function ChatSeed({
  params,
}: {
  params: PageProps<"/[locale]/chat/[id]">["params"];
}) {
  const { id } = await params;
  const user = await requireUser(`/chat/${id}`);
  const body = await loadChatBody(user, id);
  if (!body) {
    notFound();
  }
  return <ChatBodySink body={body} />;
}
