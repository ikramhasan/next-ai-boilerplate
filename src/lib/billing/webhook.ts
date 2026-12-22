import { log } from "@/lib/log";
import "server-only";
import { billingEnabled, webhookSecret } from "./config";
import { parseWebhookEvent, type WebhookEvent } from "./creem-schemas";
import { processEvent, receiveEvent } from "./events";
import { WEBHOOK_INLINE_BUDGET_MS } from "./limits";
import { verifyWebhookSignature } from "./signature";

/*
 * One webhook delivery, from raw bytes to stored event. The route
 * (`/api/billing/webhook`) and the mock's own deliveries both come through
 * here, so the mock exercises the real path, signature included.
 */

export type WebhookVerdict =
  /** Stored (or stored before): answer 200. */
  | "accepted"
  /** Billing is off, or there is no secret to verify with: answer 404. */
  | "off"
  /** Not signed with our endpoint's secret: answer 401. */
  | "bad-signature"
  /** Signed, but not an event: answer 400. */
  | "bad-body";

export async function acceptWebhook(
  rawBody: string,
  signature: string | null,
  /** How long to work on the event before answering. */
  budgetMs: number = WEBHOOK_INLINE_BUDGET_MS,
): Promise<WebhookVerdict> {
  const secret = billingEnabled() ? webhookSecret() : undefined;
  if (!secret) {
    return "off";
  }
  if (!verifyWebhookSignature(rawBody, signature, secret)) {
    return "bad-signature";
  }
  let event: WebhookEvent;
  try {
    event = parseWebhookEvent(JSON.parse(rawBody));
  } catch {
    return "bad-body";
  }
  // From here on the event is ours: a failure to store it throws, the
  // route answers 500 and Creem delivers it again.
  const stored = await receiveEvent(event);

  // Work on it now, so the user sees their plan at once. Whatever is not
  // done when the budget runs out (Creem waits 15 s for the answer) is
  // finished by the scheduler; the event is safe either way.
  let timer: ReturnType<typeof setTimeout> | undefined;
  const budget = new Promise<void>((resolve) => {
    timer = setTimeout(resolve, budgetMs);
    timer.unref?.();
  });
  const work = processEvent(stored.id).catch((error: unknown) => {
    log.error("[billing] event %s could not be worked on", event.id, error);
  });
  await Promise.race([work, budget]);
  clearTimeout(timer);
  return "accepted";
}
