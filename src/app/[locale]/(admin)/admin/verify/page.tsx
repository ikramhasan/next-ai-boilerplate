import { notFound } from "next/navigation";
import { Suspense } from "react";
import {
  AdminNeedsPasskey,
  AdminUnlock,
} from "@/components/admin/admin-unlock";
import { type AppHref, redirectTo } from "@/i18n/navigation";
import { ADMIN_VERIFY_PATH, adminReturnPath } from "@/lib/auth/redirect";
import { getAdminGate, requireUser } from "@/lib/auth/session";

/*
 * The admin passkey check, where `requireAdmin` sends an admin whose
 * session has none in the last 15 minutes (or who has no passkey: then
 * adding the first one). Once checked, back to `?next=` (an admin page).
 * Anyone who is not an admin gets the ordinary 404, like the rest of the
 * area.
 */
export default function AdminVerifyPage(
  props: PageProps<"/[locale]/admin/verify">,
) {
  return (
    <Suspense fallback={null}>
      <AdminVerifyContent {...props} />
    </Suspense>
  );
}

async function AdminVerifyContent({
  searchParams,
}: PageProps<"/[locale]/admin/verify">) {
  const next = adminReturnPath((await searchParams).next);
  const user = await requireUser(
    `${ADMIN_VERIFY_PATH}?next=${encodeURIComponent(next)}`,
  );
  const gate = await getAdminGate();
  if (gate.status === "admin") {
    // An admin page (`adminReturnPath`), so an app URL.
    redirectTo(next as AppHref);
  }
  if (gate.status === "needs-passkey") {
    return <AdminNeedsPasskey next={next} email={user.email} />;
  }
  if (gate.status === "needs-verification") {
    return <AdminUnlock next={next} />;
  }
  notFound();
}
