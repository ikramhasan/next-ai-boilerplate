import { connection } from "next/server";
import { parseAdminUserFilters } from "@/lib/admin/filters";
import { listAdminUsers } from "@/lib/admin/users";
import { withAdmin } from "@/lib/auth/route";

/*
 * The user list as JSON, with the same `?` filters as /admin/users
 * (`parseAdminUserFilters`). 404 for everyone who is not an admin.
 */
const list = withAdmin(async (request, { admin }) => {
  const filters = parseAdminUserFilters(new URL(request.url).searchParams);
  const page = await listAdminUsers(admin, filters);
  return Response.json(page, { headers: { "Cache-Control": "no-store" } });
});

export async function GET(request: Request, context: unknown) {
  // Per request, never prerendered at build time.
  await connection();
  return list(request, context);
}
