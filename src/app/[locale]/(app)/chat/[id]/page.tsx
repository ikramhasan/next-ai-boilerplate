import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { getTranslations } from "next-intl/server";
import { Suspense } from "react";
import { AdminMessagesProvider } from "@/components/admin-messages-provider";
import { ChatArea, ServerChatScreen } from "@/components/chat/chat-area";
import { ChatPageSkeleton } from "@/components/chat/chat-page-skeleton";
import { chatPageTitles } from "@/components/chat/chat-page-titles";
import { env } from "@/env";
import { requireUser } from "@/lib/auth/session";
import { seedOf } from "@/lib/chat-ui/chat-seed";
import { FOCUS_MESSAGE_PARAM } from "@/lib/chat-ui/focus-message";
import { getToolPermissionMode } from "@/lib/connections/permission";
import { isDictationEnabled } from "@/lib/dictation/config";
import { loadChatBody } from "@/lib/sync/server/body";

export async function generateMetadata(): Promise<Metadata> {
  const t = await getTranslations("metadata");
  return { title: t("chat") };
}

/*
 * One conversation. The chat area is the static shell; the conversation
 * (the session, `params` and the database) streams into it as HTML, shown
 * before any script runs. Only the part the list opens with is sent (its
 * last turns, or from the turn of `?m=`: `seedOf`), so a long chat loads
 * as fast as a short one; the browser gets the rest afterwards
 * (`ServerChatScreen`). Chats opened from here render from the replica
 * (`ChatArea`). Someone else's chat is a not-found, exactly like a
 * missing one.
 */
export default async function ChatPage({
  params,
  searchParams,
}: PageProps<"/[locale]/chat/[id]">) {
  return (
    <Suspense fallback={<ChatPageSkeleton mock={env.AI_MOCK} />}>
      <ChatArea
        titles={await chatPageTitles()}
        serverKind="chat"
        server={
          <Suspense fallback={<ChatPageSkeleton mock={env.AI_MOCK} />}>
            <Conversation params={params} searchParams={searchParams} />
          </Suspense>
        }
      />
    </Suspense>
  );
}

async function Conversation({
  params,
  searchParams,
}: {
  params: PageProps<"/[locale]/chat/[id]">["params"];
  searchParams: PageProps<"/[locale]/chat/[id]">["searchParams"];
}) {
  const { id } = await params;
  const user = await requireUser(`/chat/${id}`);
  const [body, mode, query] = await Promise.all([
    loadChatBody(user, id),
    getToolPermissionMode(user.id),
    searchParams,
  ]);
  if (!body) {
    notFound();
  }
  // As the browser reads it (`useSearchParams().get`): the first value.
  const focus = [query[FOCUS_MESSAGE_PARAM]].flat()[0] ?? null;
  const screen = (
    <ServerChatScreen
      seed={seedOf(body, focus)}
      showUsage={user.isAdmin}
      // Read per request, after the session: never in the static shell.
      dictation={isDictationEnabled()}
      permissionMode={{ mode }}
    />
  );
  // An admin sees usage figures: their labels are admin text.
  return user.isAdmin ? (
    <AdminMessagesProvider>{screen}</AdminMessagesProvider>
  ) : (
    screen
  );
}
