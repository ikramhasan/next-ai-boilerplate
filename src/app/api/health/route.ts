import { connection } from "next/server";

/** Liveness probe for load balancers and uptime monitors. */
export async function GET() {
  // Opt out of prerendering so this reflects the live server, not the build.
  await connection();
  return Response.json({ status: "ok" });
}
