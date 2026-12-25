import { z } from "zod";
import { withUser } from "@/lib/auth/route";
import { topUpIfLow } from "@/lib/billing/auto-top-up-store";
import { billingMocked } from "@/lib/billing/config";
import {
  MOCK_CARD_STEPS,
  refundMockPack,
  stepMockCard,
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
    // What the card saved for auto top-up does from now on.
    ...MOCK_CARD_STEPS,
    // The scheduler's next minute, now.
    "run-auto-top-ups",
  ]),
});

async function take(
  userId: string,
  step: z.infer<typeof schema>["step"],
): Promise<boolean> {
  if (step === "refund-pack") {
    return refundMockPack(userId);
  }
  if (step === "run-auto-top-ups") {
    await topUpIfLow(userId);
    return true;
  }
  const card = MOCK_CARD_STEPS.find((name) => name === step);
  return card
    ? stepMockCard(userId, card)
    : stepMockSubscription(
        userId,
        step as Parameters<typeof stepMockSubscription>[1],
      );
}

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
  const stepped = await take(user.id, step);
  return answer(stepped ? 200 : 409, { stepped });
});
