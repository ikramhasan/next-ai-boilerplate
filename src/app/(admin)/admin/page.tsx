import { Suspense } from "react";
import { AdminData } from "@/app/(admin)/admin/admin-data";
import { parseAdminRange } from "@/lib/admin/filters";
import { getAdminOverview } from "@/lib/admin/overview";
import { requireAdmin } from "@/lib/auth/session";

/* PLACEHOLDER markup: the admin overview (`getAdminOverview`). */
export default function AdminOverviewPage(props: PageProps<"/admin">) {
  // Per request: the admin check and the data stream in behind <Suspense>
  // (nothing of the page is prerendered).
  return (
    <Suspense fallback={null}>
      <AdminOverviewPageContent {...props} />
    </Suspense>
  );
}

async function AdminOverviewPageContent({ searchParams }: PageProps<"/admin">) {
  const admin = await requireAdmin("/admin");
  const range = parseAdminRange(await searchParams);
  const overview = await getAdminOverview(admin, range);
  return (
    <>
      <h1 className="font-semibold text-xl">Overview</h1>
      <AdminData name="overview" data={overview} />
    </>
  );
}
