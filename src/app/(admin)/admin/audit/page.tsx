import { Suspense } from "react";
import { AdminAuditLogContainer } from "@/components/admin/admin-audit-log";
import { AdminPage } from "@/components/admin/admin-page";
import { AdminAuditSkeleton } from "@/components/admin/admin-skeletons";
import { listAdminEventActors, listAdminEvents } from "@/lib/admin/events";
import { parseAdminEventFilters } from "@/lib/admin/filters";
import { requireAdmin } from "@/lib/auth/session";

/** The admin audit log (`listAdminEvents`), filtered through the URL. */
export default function AdminAuditPage(props: PageProps<"/admin/audit">) {
  // Per request: the admin check and the data stream in behind <Suspense>.
  return (
    <Suspense fallback={<AdminAuditSkeleton />}>
      <AdminAuditPageContent {...props} />
    </Suspense>
  );
}

async function AdminAuditPageContent({
  searchParams,
}: PageProps<"/admin/audit">) {
  const admin = await requireAdmin("/admin/audit");
  const filters = parseAdminEventFilters(await searchParams);
  const [events, actors] = await Promise.all([
    listAdminEvents(admin, filters),
    listAdminEventActors(admin),
  ]);
  return (
    <AdminPage
      title="Audit log"
      description="Every change an admin or the CLI made, newest first. Entries are never edited or removed."
    >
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
