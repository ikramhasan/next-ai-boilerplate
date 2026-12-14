import { Suspense } from "react";
import { AdminData } from "@/app/(admin)/admin/admin-data";
import { UsageDashboard } from "@/components/usage/usage-dashboard";
import { parseAdminRange } from "@/lib/admin/filters";
import { getAdminUsage } from "@/lib/admin/usage";
import { requireAdmin } from "@/lib/auth/session";

/* PLACEHOLDER markup: usage across all users (`getAdminUsage`). */
export default function AdminUsagePage(props: PageProps<"/admin/usage">) {
  // Per request: the admin check and the data stream in behind <Suspense>
  // (nothing of the page is prerendered).
  return (
    <Suspense fallback={null}>
      <AdminUsagePageContent {...props} />
    </Suspense>
  );
}

async function AdminUsagePageContent({
  searchParams,
}: PageProps<"/admin/usage">) {
  const admin = await requireAdmin("/admin/usage");
  const range = parseAdminRange(await searchParams);
  const usage = await getAdminUsage(admin, range);
  return (
    <>
      <h1 className="font-semibold text-xl">Usage</h1>
      <UsageDashboard
        range={usage.range}
        summary={usage.summary}
        today={usage.today}
      />
      <AdminData name="usage-by-user" data={usage.byUser} />
    </>
  );
}
