import { getTranslations } from "next-intl/server";
import { Suspense } from "react";
import { AdminOverviewView } from "@/components/admin/admin-overview";
import { AdminPage } from "@/components/admin/admin-page";
import { AdminOverviewSkeleton } from "@/components/admin/admin-skeletons";
import { listAdminEvents } from "@/lib/admin/events";
import { parseAdminEventFilters, parseAdminRange } from "@/lib/admin/filters";
import { getAdminOverview } from "@/lib/admin/overview";
import { getRevenueHeadline } from "@/lib/admin/revenue";
import { getAppSettings } from "@/lib/admin/settings";
import { withSearchParams } from "@/lib/auth/redirect";
import { requireAdmin } from "@/lib/auth/session";
import { billingEnabled } from "@/lib/billing/config";

/** The admin home (`getAdminOverview`). */
export default function AdminOverviewPage(props: PageProps<"/[locale]/admin">) {
  // Per request: the admin check and the data stream in behind <Suspense>.
  // The fallback is shapes only (no text), the same for everyone.
  return (
    <Suspense fallback={<AdminOverviewSkeleton />}>
      <AdminOverviewPageContent {...props} />
    </Suspense>
  );
}

async function AdminOverviewPageContent({
  searchParams,
}: PageProps<"/[locale]/admin">) {
  const query = await searchParams;
  const admin = await requireAdmin(withSearchParams("/admin", query));
  const t = await getTranslations("admin.pages.overview");
  const range = parseAdminRange(query);
  const now = new Date();
  const [overview, events, settings, revenue] = await Promise.all([
    getAdminOverview(admin, range, now),
    listAdminEvents(admin, parseAdminEventFilters({ pageSize: "6" })),
    getAppSettings(admin),
    billingEnabled() ? getRevenueHeadline(admin, now) : null,
  ]);
  return (
    <AdminPage title={t("title")} description={t("description")}>
      <AdminOverviewView
        overview={overview}
        events={events.rows}
        switches={settings}
        revenue={revenue}
        now={now}
      />
    </AdminPage>
  );
}
