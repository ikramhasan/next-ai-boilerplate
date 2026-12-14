import { Suspense } from "react";
import { AdminPage, AdminSection } from "@/components/admin/admin-page";
import { AdminUsageSkeleton } from "@/components/admin/admin-skeletons";
import { AdminUsersTableContainer } from "@/components/admin/admin-users-table";
import { UsageDashboard } from "@/components/usage/usage-dashboard";
import { parseAdminRange, parseAdminUserFilters } from "@/lib/admin/filters";
import { getAdminUsage } from "@/lib/admin/usage";
import { listAdminUsers } from "@/lib/admin/users";
import { requireAdmin } from "@/lib/auth/session";

/** By default the usage page's list puts the biggest spenders first. */
const BY_SPEND = { sort: "spend", dir: "desc" } as const;

/**
 * Everyone's usage together (`getAdminUsage`, the usage dashboard scoped
 * to all users), then the users with their usage (`listAdminUsers`).
 */
export default function AdminUsagePage(props: PageProps<"/admin/usage">) {
  // Per request: the admin check and the data stream in behind <Suspense>.
  return (
    <Suspense fallback={<AdminUsageSkeleton />}>
      <AdminUsagePageContent {...props} />
    </Suspense>
  );
}

async function AdminUsagePageContent({
  searchParams,
}: PageProps<"/admin/usage">) {
  const admin = await requireAdmin("/admin/usage");
  const params = await searchParams;
  const range = parseAdminRange(params);
  const filters = parseAdminUserFilters(params, BY_SPEND);
  const now = new Date();
  const [usage, list] = await Promise.all([
    getAdminUsage(admin, range, now),
    listAdminUsers(admin, filters, now),
  ]);
  return (
    <AdminPage
      title="Usage"
      description="What everyone together spent on the model, against the global daily cap. Open a person for their own usage."
    >
      <UsageDashboard
        range={usage.range}
        summary={usage.summary}
        today={usage.today}
      />
      <AdminSection
        id="usage-users"
        title="By user"
        description="Turns, tokens and spend per person over the period you pick."
        className="pt-2"
      >
        <AdminUsersTableContainer
          list={list}
          filters={filters}
          columns="usage"
          now={now.getTime()}
          defaults={BY_SPEND}
          emptyHint="Usage per person shows here once people chat."
        />
      </AdminSection>
    </AdminPage>
  );
}
