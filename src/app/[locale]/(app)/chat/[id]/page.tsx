import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { getTranslations } from "next-intl/server";
import { Suspense } from "react";
import { AdminMessagesProvider } from "@/components/admin-messages-provider";
import { ChatPageSkeleton } from "@/components/chat/chat-page-skeleton";
import { ChatScreen } from "@/components/chat/chat-screen";
import { env } from "@/env";
import { loadChat } from "@/lib/ai/chat/data";
import { requireUser } from "@/lib/auth/session";
import { branchesOf } from "@/lib/chat-ui/chat-snapshot";
import { getToolPermissionMode } from "@/lib/connections/permission";
import { isDictationEnabled } from "@/lib/dictation/config";
import { getChatFeedback } from "@/lib/feedback/store";

export async function generateMetadata(): Promise<Metadata> {
  const t = await getTranslations("metadata");
  return { title: t("chat") };
}

/*
 * One conversation. The frame prerenders; the conversation (the session,
 * `params` and the database) streams into a skeleton of the same layout.
 * Someone else's chat is a not-found, exactly like a missing one.
 */
export default function ChatPage({ params }: PageProps<"/[locale]/chat/[id]">) {
  return (
    <Suspense fallback={<ChatPageSkeleton mock={env.AI_MOCK} />}>
      <Conversation params={params} />
    </Suspense>
  );
}

async function Conversation({
  params,
}: {
  params: PageProps<"/[locale]/chat/[id]">["params"];
}) {
  const { id } = await params;
  const user = await requireUser(`/chat/${id}`);
  const [loaded, mode] = await Promise.all([
    loadChat(user.id, id, { showUsage: user.isAdmin }),
    getToolPermissionMode(user.id),
  ]);
  if (!loaded) {
    notFound();
  }
  const feedback = await getChatFeedback(user.id, loaded.chat.id);
  const screen = (
    <ChatScreen
      key={loaded.chat.id}
      chatId={loaded.chat.id}
      initialMessages={loaded.uiMessages}
      activeRunId={loaded.activeRunId}
      model={loaded.chat.modelId}
      effort={loaded.chat.effort}
      title={loaded.chat.title}
      unread={loaded.chat.unread}
      branches={branchesOf(loaded.messages)}
      showUsage={user.isAdmin}
      // Read per request, after the session: never in the static shell.
      dictation={isDictationEnabled()}
      initialFeedback={feedback}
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
