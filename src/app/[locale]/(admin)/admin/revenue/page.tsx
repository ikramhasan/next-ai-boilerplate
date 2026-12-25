import { notFound } from "next/navigation";
import { getTranslations } from "next-intl/server";
import { Suspense } from "react";
import { AdminCancellationsView } from "@/components/admin/admin-cancellations";
import { AdminPage } from "@/components/admin/admin-page";
import { AdminRevenueView } from "@/components/admin/admin-revenue";
import { AdminRevenueRange } from "@/components/admin/admin-revenue-range";
import { AdminRevenueSkeleton } from "@/components/admin/admin-skeletons";
import {
  UsageRangeBody,
  UsageRangeProvider,
} from "@/components/usage/usage-range-control";
import { getAdminCancellations } from "@/lib/admin/cancellations";
import {
  parseAdminCancellationsPage,
  parseRevenueRange,
} from "@/lib/admin/filters";
import { getAdminRevenue } from "@/lib/admin/revenue";
import { withSearchParams } from "@/lib/auth/redirect";
import { requireAdmin } from "@/lib/auth/session";
import { billingEnabled } from "@/lib/billing/config";

/**
 * Revenue (`getAdminRevenue`) over the range in the URL
 * (`parseRevenueRange`, the last 12 months by default): MRR, subscribers,
 * how they move, convert and stay, the margin after AI cost, and why people
 * cancelled. Without
 * paid plans in this deployment there is nothing to show: the ordinary
 * 404, like the billing page.
 */
export default function AdminRevenuePage(
  props: PageProps<"/[locale]/admin/revenue">,
) {
  // Per request: the admin check and the data stream in behind <Suspense>.
  return (
    <Suspense fallback={<AdminRevenueSkeleton />}>
      <AdminRevenuePageContent {...props} />
    </Suspense>
  );
}

async function AdminRevenuePageContent({
  searchParams,
}: PageProps<"/[locale]/admin/revenue">) {
  const query = await searchParams;
  const admin = await requireAdmin(withSearchParams("/admin/revenue", query));
  if (!billingEnabled()) {
    notFound();
  }
  const t = await getTranslations("admin.pages.revenue");
  const range = parseRevenueRange(query);
  const revenue = await getAdminRevenue(admin, range);
  const cancellations = await getAdminCancellations(
    admin,
    revenue.window,
    parseAdminCancellationsPage(query),
  );
  return (
    <UsageRangeProvider>
      <AdminPage
        title={t("title")}
        actions={
          <AdminRevenueRange
            range={range}
            firstDay={revenue.window.firstDay}
            lastDay={revenue.window.lastDay}
          />
        }
      >
        <UsageRangeBody className="flex flex-col gap-6">
          <AdminRevenueView revenue={revenue} />
          <AdminCancellationsView cancellations={cancellations} />
        </UsageRangeBody>
      </AdminPage>
    </UsageRangeProvider>
  );
}
