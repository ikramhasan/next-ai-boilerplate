import { getTranslations } from "next-intl/server";
import { Suspense } from "react";
import { AdminPage } from "@/components/admin/admin-page";
import { AdminWaitlistSkeleton } from "@/components/admin/admin-skeletons";
import { AdminWaitlistContainer } from "@/components/admin/admin-waitlist";
import { parseAdminWaitlistFilters } from "@/lib/admin/filters";
import { listWaitlist } from "@/lib/admin/waitlist";
import { withSearchParams } from "@/lib/auth/redirect";
import { requireAdmin } from "@/lib/auth/session";

/**
 * The waitlist (`listWaitlist`), filtered through the URL. Invitations
 * are sent from here (`src/lib/admin/actions.ts`).
 */
export default function AdminWaitlistPage(
  props: PageProps<"/[locale]/admin/waitlist">,
) {
  // Per request: the admin check and the data stream in behind <Suspense>.
  return (
    <Suspense fallback={<AdminWaitlistSkeleton />}>
      <AdminWaitlistPageContent {...props} />
    </Suspense>
  );
}

async function AdminWaitlistPageContent({
  searchParams,
}: PageProps<"/[locale]/admin/waitlist">) {
  const query = await searchParams;
  const admin = await requireAdmin(withSearchParams("/admin/waitlist", query));
  const t = await getTranslations("admin.pages.waitlist");
  const filters = parseAdminWaitlistFilters(query);
  const list = await listWaitlist(admin, filters);
  return (
    <AdminPage title={t("title")}>
      <AdminWaitlistContainer
        list={list}
        filters={filters}
        now={Date.now()}
        adminEmail={admin.user.email}
      />
    </AdminPage>
  );
}
