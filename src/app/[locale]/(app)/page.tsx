import type { Metadata } from "next";
import { cookies } from "next/headers";
import { getTranslations } from "next-intl/server";
import { Suspense } from "react";
import { AdminMessagesProvider } from "@/components/admin-messages-provider";
import { ChatArea } from "@/components/chat/chat-area";
import { ChatPageSkeleton } from "@/components/chat/chat-page-skeleton";
import { chatPageTitles } from "@/components/chat/chat-page-titles";
import { NewChatScreen } from "@/components/chat/new-chat-screen";
import { env } from "@/env";
import { requireUser } from "@/lib/auth/session";
import { MODEL_COOKIE, modelChoiceFromCookie } from "@/lib/chat-ui/preferences";
import { getToolPermissionMode } from "@/lib/connections/permission";
import { isDictationEnabled } from "@/lib/dictation/config";

export async function generateMetadata(): Promise<Metadata> {
  const t = await getTranslations("metadata");
  return { title: t("newChat") };
}

/*
 * The signed-in home is a new chat. The chat area is the static shell; the
 * new chat (the session's facts and the model cookie) streams into it as
 * HTML, so it shows before any script runs. Opening a chat from here is a
 * shallow switch (`ChatArea`). Anonymous visitors are sent to /sign-in by
 * the proxy (optimistically) and by `requireUser()` (authoritatively).
 */
export default async function NewChatPage() {
  const skeleton = <ChatPageSkeleton mock={env.AI_MOCK} title={false} />;
  return (
    <Suspense fallback={skeleton}>
      <ChatArea
        titles={await chatPageTitles()}
        serverKind="new"
        server={
          <Suspense fallback={skeleton}>
            <NewChat />
          </Suspense>
        }
      />
    </Suspense>
  );
}

async function NewChat() {
  const user = await requireUser("/");
  const [jar, mode] = await Promise.all([
    cookies(),
    getToolPermissionMode(user.id),
  ]);
  const choice = modelChoiceFromCookie(jar.get(MODEL_COOKIE)?.value);
  const screen = (
    <NewChatScreen
      model={choice.model}
      effort={choice.effort}
      userName={user.name.trim().split(/\s+/)[0] || undefined}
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
