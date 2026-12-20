import { z } from "zod";
import { withUser } from "@/lib/auth/route";
import { billingMocked } from "@/lib/billing/config";
import {
  refundMockPack,
  stepMockSubscription,
} from "@/lib/billing/mock-controls";

/*
 * Test scaffolding: move the signed-in user's own mock subscription one
 * step through its life (a renewal, a failed payment, a refund, ...), as
 * the provider would over weeks. Answers 404 unless CREEM_MOCK=true, so it
 * does not exist in a real deployment. e2e drives it; nothing in the app
 * calls it.
 */

const schema = z.object({
  step: z.enum([
    "renew",
    "fail-payment",
    "recover",
    "refund",
    "dispute",
    // The user's latest credit pack is refunded.
    "refund-pack",
  ]),
});

function answer(status: number, body: unknown): Response {
  return Response.json(body, {
    status,
    headers: { "Cache-Control": "no-store" },
  });
}

export const POST = withUser(async (request, { user }) => {
  if (!billingMocked()) {
    return answer(404, { error: "not_found" });
  }
  const parsed = schema.safeParse(await request.json().catch(() => null));
  if (!parsed.success) {
    return answer(400, { error: "bad_request" });
  }
  const { step } = parsed.data;
  const stepped =
    step === "refund-pack"
      ? await refundMockPack(user.id)
      : await stepMockSubscription(user.id, step);
  return answer(stepped ? 200 : 409, { stepped });
});
