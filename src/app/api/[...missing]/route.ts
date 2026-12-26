import { connection } from "next/server";
import { notFoundResponse } from "@/lib/auth/session";

/*
 * Every API path without a route, for every method: the same small 404 the
 * admin API answers outsiders with (`notFoundResponse`), without the path
 * asked for. Next.js's own not-found page names it, which told an admin route
 * from one that does not exist (`src/proxy.ts` sends outsiders here).
 */
async function missing(): Promise<Response> {
  // Per request, never prerendered at build time.
  await connection();
  return notFoundResponse();
}

export {
  missing as DELETE,
  missing as GET,
  missing as HEAD,
  missing as OPTIONS,
  missing as PATCH,
  missing as POST,
  missing as PUT,
};
