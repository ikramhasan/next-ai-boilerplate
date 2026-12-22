import { getTranslations } from "next-intl/server";
import { Suspense } from "react";
import { AdminPage, AdminSection } from "@/components/admin/admin-page";
import { AdminUsageSkeleton } from "@/components/admin/admin-skeletons";
import { AdminUsersTableContainer } from "@/components/admin/admin-users-table";
import { UsageDashboard } from "@/components/usage/usage-dashboard";
import { parseAdminRange, parseAdminUserFilters } from "@/lib/admin/filters";
import { getAdminUsage } from "@/lib/admin/usage";
import { listAdminUsers } from "@/lib/admin/users";
import { withSearchParams } from "@/lib/auth/redirect";
import { requireAdmin } from "@/lib/auth/session";

/** By default the usage page's list puts the biggest spenders first. */
const BY_SPEND = { sort: "spend", dir: "desc" } as const;

/**
 * Everyone's usage together (`getAdminUsage`, the usage dashboard scoped
 * to all users), then the users with their usage (`listAdminUsers`).
 */
export default function AdminUsagePage(
  props: PageProps<"/[locale]/admin/usage">,
) {
  // Per request: the admin check and the data stream in behind <Suspense>.
  return (
    <Suspense fallback={<AdminUsageSkeleton />}>
      <AdminUsagePageContent {...props} />
    </Suspense>
  );
}

async function AdminUsagePageContent({
  searchParams,
}: PageProps<"/[locale]/admin/usage">) {
  const params = await searchParams;
  const admin = await requireAdmin(withSearchParams("/admin/usage", params));
  const t = await getTranslations("admin.pages.usage");
  const range = parseAdminRange(params);
  const filters = parseAdminUserFilters(params, BY_SPEND);
  const now = new Date();
  const [usage, list] = await Promise.all([
    getAdminUsage(admin, range, now),
    listAdminUsers(admin, filters, now),
  ]);
  return (
    <AdminPage title={t("title")} description={t("description")}>
      <UsageDashboard
        range={usage.range}
        summary={usage.summary}
        today={usage.today}
      />
      <AdminSection
        id="usage-users"
        title={t("byUserTitle")}
        description={t("byUserDescription")}
        className="pt-2"
      >
        <AdminUsersTableContainer
          list={list}
          filters={filters}
          columns="usage"
          now={now.getTime()}
          defaults={BY_SPEND}
          emptyHint={t("byUserEmpty")}
        />
      </AdminSection>
    </AdminPage>
  );
}
