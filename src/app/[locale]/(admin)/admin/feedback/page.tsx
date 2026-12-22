import { getTranslations } from "next-intl/server";
import { Suspense } from "react";
import { AdminFeedbackContainer } from "@/components/admin/admin-feedback";
import { AdminPage } from "@/components/admin/admin-page";
import { AdminFeedbackSkeleton } from "@/components/admin/admin-skeletons";
import { listAdminFeedback } from "@/lib/admin/feedback";
import { parseAdminFeedbackFilters } from "@/lib/admin/filters";
import { withSearchParams } from "@/lib/auth/redirect";
import { requireAdmin } from "@/lib/auth/session";

/**
 * Users' ratings of answers (`listAdminFeedback`), filtered through the
 * URL. Each row opens the chat at the rated answer (recorded there).
 */
export default function AdminFeedbackPage(
  props: PageProps<"/[locale]/admin/feedback">,
) {
  // Per request: the admin check and the data stream in behind <Suspense>.
  return (
    <Suspense fallback={<AdminFeedbackSkeleton />}>
      <AdminFeedbackPageContent {...props} />
    </Suspense>
  );
}

async function AdminFeedbackPageContent({
  searchParams,
}: PageProps<"/[locale]/admin/feedback">) {
  const query = await searchParams;
  const admin = await requireAdmin(withSearchParams("/admin/feedback", query));
  const t = await getTranslations("admin.pages.feedback");
  const filters = parseAdminFeedbackFilters(query);
  const list = await listAdminFeedback(admin, filters);
  return (
    <AdminPage title={t("title")} description={t("description")}>
      <AdminFeedbackContainer list={list} filters={filters} now={Date.now()} />
    </AdminPage>
  );
}
