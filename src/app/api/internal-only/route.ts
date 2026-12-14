import { connection } from "next/server";

/*
 * Where `next.config.ts` rewrites internet requests for the internal
 * workflow routes (`/.well-known/workflow/*` carrying Cloudflare's
 * headers). Answers like a missing route and never reads the body.
 */
async function refuse(): Promise<Response> {
  await connection();
  return Response.json(
    { error: "not_found" },
    { status: 404, headers: { "Cache-Control": "no-store" } },
  );
}

export {
  refuse as DELETE,
  refuse as GET,
  refuse as PATCH,
  refuse as POST,
  refuse as PUT,
};
