import { getTranslations } from "next-intl/server";
import { Suspense } from "react";
import { AdminGiftsContainer } from "@/components/admin/admin-gifts";
import { AdminPage } from "@/components/admin/admin-page";
import { AdminGiftsSkeleton } from "@/components/admin/admin-skeletons";
import { parseAdminGiftFilters } from "@/lib/admin/filters";
import { listGifts } from "@/lib/admin/gifts";
import { withSearchParams } from "@/lib/auth/redirect";
import { requireAdmin } from "@/lib/auth/session";

/** Gift codes (`src/lib/admin/gifts.ts`), filtered through the URL. */
export default function AdminGiftsPage(
  props: PageProps<"/[locale]/admin/gifts">,
) {
  // Per request: the admin check and the data stream in behind <Suspense>.
  return (
    <Suspense fallback={<AdminGiftsSkeleton />}>
      <AdminGiftsPageContent {...props} />
    </Suspense>
  );
}

async function AdminGiftsPageContent({
  searchParams,
}: PageProps<"/[locale]/admin/gifts">) {
  const query = await searchParams;
  const admin = await requireAdmin(withSearchParams("/admin/gifts", query));
  const t = await getTranslations("admin.pages.gifts");
  const filters = parseAdminGiftFilters(query);
  const list = await listGifts(admin, filters);
  return (
    <AdminPage title={t("title")}>
      <AdminGiftsContainer
        list={list}
        filters={filters}
        adminEmail={admin.user.email}
      />
    </AdminPage>
  );
}
