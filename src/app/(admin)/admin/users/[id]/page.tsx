import { notFound } from "next/navigation";
import { Suspense } from "react";
import { AdminUserActions } from "@/app/(admin)/admin/admin-actions";
import { AdminData } from "@/app/(admin)/admin/admin-data";
import { UsageDashboard } from "@/components/usage/usage-dashboard";
import { parseAdminUserDetail } from "@/lib/admin/filters";
import { getAdminUser } from "@/lib/admin/user-detail";
import { requireAdmin } from "@/lib/auth/session";

/* PLACEHOLDER markup: one account (`getAdminUser`) and its actions. */
export default function AdminUserPage(props: PageProps<"/admin/users/[id]">) {
  // Per request: the admin check and the data stream in behind <Suspense>
  // (nothing of the page is prerendered).
  return (
    <Suspense fallback={null}>
      <AdminUserPageContent {...props} />
    </Suspense>
  );
}

async function AdminUserPageContent({
  params,
  searchParams,
}: PageProps<"/admin/users/[id]">) {
  const { id } = await params;
  const admin = await requireAdmin(`/admin/users/${id}`);
  const options = parseAdminUserDetail(await searchParams);
  const detail = await getAdminUser(admin, id, options);
  if (!detail) {
    notFound();
  }
  const actionable = !(detail.user.admin || detail.user.id === admin.user.id);
  return (
    <>
      <h1 className="font-semibold text-xl">{detail.user.email}</h1>
      {actionable ? (
        <AdminUserActions
          userId={detail.user.id}
          banned={detail.user.ban !== null}
          customCapNanoUsd={detail.user.customCapNanoUsd}
        />
      ) : (
        <p className="text-muted-foreground text-sm">
          Admins (and your own account) cannot be changed here.
        </p>
      )}
      <UsageDashboard
        range={options.range}
        summary={detail.usage}
        today={detail.today}
      />
      <AdminData name="user" data={detail} />
    </>
  );
}
