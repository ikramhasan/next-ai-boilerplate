import { connection } from "next/server";
import { withUser } from "@/lib/auth/route";
import { getCreditBalance } from "@/lib/credits/balance";

/*
 * The signed-in user's credits, as micro-credit numbers only (no dollars,
 * prices or tokens): what the sidebar's credit meter refetches when a turn
 * ends and when the tab regains focus. The first value is rendered on the
 * server (`SidebarCredits`).
 */
const read = withUser(async (_request, { user }) => {
  const { grantedMicros, usedMicros, remainingMicros } = await getCreditBalance(
    user.id,
  );
  return Response.json(
    { grantedMicros, usedMicros, remainingMicros },
    { headers: { "Cache-Control": "no-store" } },
  );
});

export async function GET(request: Request, context: unknown) {
  // Per request, never prerendered at build time.
  await connection();
  return read(request, context);
}
