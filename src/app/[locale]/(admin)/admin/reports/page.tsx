import { getTranslations } from "next-intl/server";
import { Suspense } from "react";
import { AdminPage } from "@/components/admin/admin-page";
import { AdminReportsContainer } from "@/components/admin/admin-reports";
import { AdminReportsSkeleton } from "@/components/admin/admin-skeletons";
import { parseAdminReportFilters } from "@/lib/admin/filters";
import { listShareReports } from "@/lib/admin/share-reports";
import { withSearchParams } from "@/lib/auth/redirect";
import { requireAdmin } from "@/lib/auth/session";

/** Public links viewers reported (`listShareReports`), filtered by the URL. */
export default function AdminReportsPage(
  props: PageProps<"/[locale]/admin/reports">,
) {
  // Per request: the admin check and the data stream in behind <Suspense>.
  return (
    <Suspense fallback={<AdminReportsSkeleton />}>
      <AdminReportsPageContent {...props} />
    </Suspense>
  );
}

async function AdminReportsPageContent({
  searchParams,
}: PageProps<"/[locale]/admin/reports">) {
  const query = await searchParams;
  const admin = await requireAdmin(withSearchParams("/admin/reports", query));
  const t = await getTranslations("admin.pages.reports");
  const filters = parseAdminReportFilters(query);
  const list = await listShareReports(admin, filters);
  return (
    <AdminPage title={t("title")} description={t("description")}>
      <AdminReportsContainer
        list={list}
        filters={filters}
        adminEmail={admin.user.email}
      />
    </AdminPage>
  );
}
