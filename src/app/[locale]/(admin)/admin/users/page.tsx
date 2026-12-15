import { getTranslations } from "next-intl/server";
import { Suspense } from "react";
import { AdminPage } from "@/components/admin/admin-page";
import { AdminUsersSkeleton } from "@/components/admin/admin-skeletons";
import { AdminUsersTableContainer } from "@/components/admin/admin-users-table";
import { parseAdminUserFilters } from "@/lib/admin/filters";
import { listAdminUsers } from "@/lib/admin/users";
import { requireAdmin } from "@/lib/auth/session";

/** Every account, filtered, sorted and paged on the server (`listAdminUsers`). */
export default function AdminUsersPage(
  props: PageProps<"/[locale]/admin/users">,
) {
  // Per request: the admin check and the data stream in behind <Suspense>.
  return (
    <Suspense fallback={<AdminUsersSkeleton />}>
      <AdminUsersPageContent {...props} />
    </Suspense>
  );
}

async function AdminUsersPageContent({
  searchParams,
}: PageProps<"/[locale]/admin/users">) {
  const admin = await requireAdmin("/admin/users");
  const t = await getTranslations("admin.pages.users");
  const filters = parseAdminUserFilters(await searchParams);
  const now = new Date();
  const list = await listAdminUsers(admin, filters, now);
  return (
    <AdminPage title={t("title")} description={t("description")}>
      <AdminUsersTableContainer
        list={list}
        filters={filters}
        columns="accounts"
        now={now.getTime()}
      />
    </AdminPage>
  );
}
