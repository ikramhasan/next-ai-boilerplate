import { getTranslations } from "next-intl/server";
import { Suspense } from "react";
import { AdminAuditLogContainer } from "@/components/admin/admin-audit-log";
import { AdminPage } from "@/components/admin/admin-page";
import { AdminAuditSkeleton } from "@/components/admin/admin-skeletons";
import { listAdminEventActors, listAdminEvents } from "@/lib/admin/events";
import { parseAdminEventFilters } from "@/lib/admin/filters";
import { withSearchParams } from "@/lib/auth/redirect";
import { requireAdmin } from "@/lib/auth/session";

/** The admin audit log (`listAdminEvents`), filtered through the URL. */
export default function AdminAuditPage(
  props: PageProps<"/[locale]/admin/audit">,
) {
  // Per request: the admin check and the data stream in behind <Suspense>.
  return (
    <Suspense fallback={<AdminAuditSkeleton />}>
      <AdminAuditPageContent {...props} />
    </Suspense>
  );
}

async function AdminAuditPageContent({
  searchParams,
}: PageProps<"/[locale]/admin/audit">) {
  const query = await searchParams;
  const admin = await requireAdmin(withSearchParams("/admin/audit", query));
  const t = await getTranslations("admin.pages.audit");
  const filters = parseAdminEventFilters(query);
  const [events, actors] = await Promise.all([
    listAdminEvents(admin, filters),
    listAdminEventActors(admin),
  ]);
  return (
    <AdminPage title={t("title")} description={t("description")}>
      <AdminAuditLogContainer
        list={events}
        filters={filters}
        actors={actors}
        targetLabel={
          filters.target
            ? (events.rows.find((row) => row.targetUserId === filters.target)
                ?.targetEmail ?? null)
            : null
        }
        now={Date.now()}
      />
    </AdminPage>
  );
}
