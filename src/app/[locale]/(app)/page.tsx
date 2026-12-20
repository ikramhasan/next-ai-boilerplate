import type { Metadata } from "next";
import { getTranslations } from "next-intl/server";
import { Suspense } from "react";
import { ChatArea } from "@/components/chat/chat-area";
import { ChatPageSkeleton } from "@/components/chat/chat-page-skeleton";
import { chatPageTitles } from "@/components/chat/chat-page-titles";
import { env } from "@/env";
import { requireUser } from "@/lib/auth/session";

export async function generateMetadata(): Promise<Metadata> {
  const t = await getTranslations("metadata");
  return { title: t("newChat") };
}

/*
 * The signed-in home is a new chat. The chat area is the static shell and
 * renders from the browser (session facts, the local replica); opening a
 * chat from here is a shallow switch (`ChatArea`). Anonymous visitors are
 * sent to /sign-in by the proxy (optimistically) and by `requireUser()`
 * (authoritatively).
 */
export default async function NewChatPage() {
  return (
    <>
      <Suspense
        fallback={<ChatPageSkeleton mock={env.AI_MOCK} title={false} />}
      >
        <ChatArea titles={await chatPageTitles()} />
      </Suspense>
      <Suspense fallback={null}>
        <SignedIn />
      </Suspense>
    </>
  );
}

async function SignedIn() {
  await requireUser("/");
  return null;
}
