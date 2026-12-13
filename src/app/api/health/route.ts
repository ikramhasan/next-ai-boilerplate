import { connection } from "next/server";

/**
 * Liveness probe for load balancers and uptime monitors: answers as long as
 * the process serves requests, and touches no dependency, so a database
 * outage never gets healthy instances restarted. Readiness (database
 * included) is `/api/health/ready`.
 */
export async function GET() {
  // Opt out of prerendering so this reflects the live server, not the build.
  await connection();
  return Response.json(
    { status: "ok" },
    { headers: { "Cache-Control": "no-store" } },
  );
}
