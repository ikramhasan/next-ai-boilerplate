import { Suspense } from "react";
import { AdminData } from "@/app/(admin)/admin/admin-data";
import { listAdminEvents } from "@/lib/admin/events";
import { parseAdminEventFilters } from "@/lib/admin/filters";
import { requireAdmin } from "@/lib/auth/session";

/* PLACEHOLDER markup: the admin audit log (`listAdminEvents`). */
export default function AdminAuditPage(props: PageProps<"/admin/audit">) {
  // Per request: the admin check and the data stream in behind <Suspense>
  // (nothing of the page is prerendered).
  return (
    <Suspense fallback={null}>
      <AdminAuditPageContent {...props} />
    </Suspense>
  );
}

async function AdminAuditPageContent({
  searchParams,
}: PageProps<"/admin/audit">) {
  const admin = await requireAdmin("/admin/audit");
  const filters = parseAdminEventFilters(await searchParams);
  const events = await listAdminEvents(admin, filters);
  return (
    <>
      <h1 className="font-semibold text-xl">Audit log ({events.total})</h1>
      <AdminData name="audit" data={{ filters, ...events }} />
    </>
  );
}
