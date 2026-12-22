import { notFound } from "next/navigation";
import { getTranslations } from "next-intl/server";
import { Suspense } from "react";
import { AdminPage } from "@/components/admin/admin-page";
import { AdminUserChatsSkeleton } from "@/components/admin/admin-skeletons";
import { AdminUserChatsContainer } from "@/components/admin/admin-user-chats";
import { listAdminUserChats } from "@/lib/admin/chats";
import { parseAdminChatList } from "@/lib/admin/filters";
import { withSearchParams } from "@/lib/auth/redirect";
import { requireAdmin } from "@/lib/auth/session";

/**
 * One user's chats (`listAdminUserChats`). Titles are conversation
 * content: loading this page records `chat.list` in the audit log.
 */
export default function AdminUserChatsPage(
  props: PageProps<"/[locale]/admin/users/[id]/chats">,
) {
  // Per request: the admin check and the data stream in behind <Suspense>.
  return (
    <Suspense fallback={<AdminUserChatsSkeleton />}>
      <AdminUserChatsPageContent {...props} />
    </Suspense>
  );
}

async function AdminUserChatsPageContent({
  params,
  searchParams,
}: PageProps<"/[locale]/admin/users/[id]/chats">) {
  const { id } = await params;
  const query = await searchParams;
  const admin = await requireAdmin(
    withSearchParams(`/admin/users/${id}/chats`, query),
  );
  const t = await getTranslations("admin.pages");
  const options = parseAdminChatList(query);
  const list = await listAdminUserChats(admin, id, options);
  if (!list) {
    notFound();
  }
  const owner = list.owner.name.trim() || list.owner.email;
  return (
    <AdminPage
      title={t("chats.title")}
      description={t("chats.description", { owner })}
      crumbs={[
        { label: t("user.crumb"), href: "/admin/users" },
        { label: owner, href: `/admin/users/${list.owner.id}` },
      ]}
    >
      <AdminUserChatsContainer
        userId={list.owner.id}
        list={list}
        now={Date.now()}
      />
    </AdminPage>
  );
}
