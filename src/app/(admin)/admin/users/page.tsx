import Link from "next/link";
import { Suspense } from "react";
import { AdminData } from "@/app/(admin)/admin/admin-data";
import { parseAdminUserFilters } from "@/lib/admin/filters";
import { listAdminUsers } from "@/lib/admin/users";
import { requireAdmin } from "@/lib/auth/session";

/* PLACEHOLDER markup: the user list (`listAdminUsers`). */
export default function AdminUsersPage(props: PageProps<"/admin/users">) {
  // Per request: the admin check and the data stream in behind <Suspense>
  // (nothing of the page is prerendered).
  return (
    <Suspense fallback={null}>
      <AdminUsersPageContent {...props} />
    </Suspense>
  );
}

async function AdminUsersPageContent({
  searchParams,
}: PageProps<"/admin/users">) {
  const admin = await requireAdmin("/admin/users");
  const filters = parseAdminUserFilters(await searchParams);
  const list = await listAdminUsers(admin, filters);
  return (
    <>
      <h1 className="font-semibold text-xl">Users ({list.total})</h1>
      <ul className="flex flex-col gap-1 text-sm">
        {list.rows.map((row) => (
          <li key={row.id}>
            <Link href={`/admin/users/${row.id}`} className="underline">
              {row.email}
            </Link>{" "}
            {row.admin ? "(admin)" : null} {row.ban ? "(banned)" : null}
          </li>
        ))}
      </ul>
      <AdminData name="users" data={{ filters, ...list }} />
    </>
  );
}
