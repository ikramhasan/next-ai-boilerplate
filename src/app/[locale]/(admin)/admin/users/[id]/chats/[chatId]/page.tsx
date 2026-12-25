import { notFound } from "next/navigation";
import { useTranslations } from "next-intl";
import { getTranslations } from "next-intl/server";
import { Suspense } from "react";
import {
  AdminChatReadOnlyNote,
  AdminChatTranscriptContainer,
} from "@/components/admin/admin-chat-view";
import { AdminPage } from "@/components/admin/admin-page";
import { AdminRunDetailsButton } from "@/components/admin/admin-run-details";
import { AdminChatSkeleton } from "@/components/admin/admin-skeletons";
import { useAdminFormat } from "@/components/admin/use-admin-format";
import { type AdminChatView, getAdminChat } from "@/lib/admin/chats";
import { parseAdminChatView } from "@/lib/admin/filters";
import { modelDisplayName } from "@/lib/ai/models";
import { withSearchParams } from "@/lib/auth/redirect";
import { requireAdmin } from "@/lib/auth/session";

/**
 * A user's chat, read-only (`getAdminChat`): the owner's selected version,
 * or the one through `?message=`. Loading it records `chat.view`.
 */
export default function AdminUserChatPage(
  props: PageProps<"/[locale]/admin/users/[id]/chats/[chatId]">,
) {
  // Per request: the admin check and the data stream in behind <Suspense>.
  return (
    <Suspense fallback={<AdminChatSkeleton />}>
      <AdminUserChatPageContent {...props} />
    </Suspense>
  );
}

async function AdminUserChatPageContent({
  params,
  searchParams,
}: PageProps<"/[locale]/admin/users/[id]/chats/[chatId]">) {
  const { id, chatId } = await params;
  const query = await searchParams;
  const admin = await requireAdmin(
    withSearchParams(`/admin/users/${id}/chats/${chatId}`, query),
  );
  const t = await getTranslations("admin");
  const options = parseAdminChatView(query);
  const view = await getAdminChat(admin, id, chatId, options);
  if (!view) {
    notFound();
  }
  const { owner, chat } = view;
  const ownerLabel = owner.name.trim() || owner.email;
  return (
    <AdminPage
      title={chat.title ?? t("userChats.untitled")}
      description={<ChatFacts chat={chat} now={Date.now()} />}
      actions={
        <AdminRunDetailsButton
          userId={owner.id}
          chat={{ id: chat.id, title: chat.title }}
        />
      }
      crumbs={[
        { label: t("pages.user.crumb"), href: "/admin/users" },
        { label: ownerLabel, href: `/admin/users/${owner.id}` },
        {
          label: t("pages.chats.title"),
          href: `/admin/users/${owner.id}/chats`,
        },
      ]}
    >
      <div className="mx-auto flex w-full max-w-[45rem] flex-col gap-6">
        <AdminChatReadOnlyNote owner={ownerLabel} />
        <AdminChatTranscriptContainer
          userId={owner.id}
          chatId={chat.id}
          data={{
            messages: view.messages,
            branches: view.branches,
            focusMessageId: view.focusMessageId,
            writingMessageId: view.writingMessageId,
            feedback: view.feedback,
          }}
        />
      </div>
    </AdminPage>
  );
}

/** When it started and last moved, the model, and its state. */
function ChatFacts({
  chat,
  now,
}: {
  chat: AdminChatView["chat"];
  now: number;
}) {
  const t = useTranslations("admin.pages.chat");
  const format = useAdminFormat();
  const facts = [
    t("started", { date: format.date(chat.createdAt) }),
    t("lastMessage", { when: format.relative(chat.lastMessageAt, now) }),
    modelDisplayName(chat.modelId) ?? chat.modelId,
    chat.archived ? t("archived") : null,
    chat.running ? t("running") : null,
  ].filter((fact): fact is string => fact !== null);
  return facts.join(" · ");
}
