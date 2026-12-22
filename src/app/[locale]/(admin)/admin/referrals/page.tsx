import { notFound } from "next/navigation";
import { getTranslations } from "next-intl/server";
import { Suspense } from "react";
import { AdminPage } from "@/components/admin/admin-page";
import {
  AdminReferralListContainer,
  AdminReferralStats,
} from "@/components/admin/admin-referrals";
import { AdminRevenueRange } from "@/components/admin/admin-revenue-range";
import { AdminRevenueSkeleton } from "@/components/admin/admin-skeletons";
import {
  UsageRangeBody,
  UsageRangeProvider,
} from "@/components/usage/usage-range-control";
import {
  parseAdminReferralFilters,
  parseRevenueRange,
} from "@/lib/admin/filters";
import { getReferralFigures, listAdminReferrals } from "@/lib/admin/referrals";
import { withSearchParams } from "@/lib/auth/redirect";
import { requireAdmin } from "@/lib/auth/session";
import { billingEnabled } from "@/lib/billing/config";

/**
 * Referrals (`src/lib/admin/referrals.ts`): the figures over the range in
 * the URL, and everyone who came through one. Without paid plans in this
 * deployment there are none: the ordinary 404, like the revenue page.
 */
export default function AdminReferralsPage(
  props: PageProps<"/[locale]/admin/referrals">,
) {
  // Per request: the admin check and the data stream in behind <Suspense>.
  return (
    <Suspense fallback={<AdminRevenueSkeleton />}>
      <AdminReferralsPageContent {...props} />
    </Suspense>
  );
}

async function AdminReferralsPageContent({
  searchParams,
}: PageProps<"/[locale]/admin/referrals">) {
  const query = await searchParams;
  const admin = await requireAdmin(withSearchParams("/admin/referrals", query));
  if (!billingEnabled()) {
    notFound();
  }
  const t = await getTranslations("admin.pages.referrals");
  const range = parseRevenueRange(query);
  const filters = parseAdminReferralFilters(query);
  const [figures, list] = await Promise.all([
    getReferralFigures(admin, range),
    listAdminReferrals(admin, filters),
  ]);
  return (
    <UsageRangeProvider>
      <AdminPage
        title={t("title")}
        actions={
          <AdminRevenueRange
            range={range}
            firstDay={figures.firstDay}
            lastDay={figures.lastDay}
          />
        }
      >
        <UsageRangeBody>
          <AdminReferralStats figures={figures} />
        </UsageRangeBody>
        <AdminReferralListContainer
          list={list}
          filters={filters}
          adminEmail={admin.user.email}
        />
      </AdminPage>
    </UsageRangeProvider>
  );
}
