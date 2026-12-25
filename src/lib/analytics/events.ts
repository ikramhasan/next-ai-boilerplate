import type { CancelReason } from "@/lib/billing/cancel-answer";

/*
 * Every product event the app sends, and exactly what each carries. The
 * compiler refuses anything else, so nothing content-like can slip in.
 * Names are part of dashboards: never rename or repurpose one.
 *
 * Never here: text a user wrote or read, titles, file names, search terms,
 * an app's or tool's arguments. Money and token figures only on events the
 * server sends (AGENTS.md "Analytics").
 */

type Interval = "month" | "year";

/** Sent by the server, about the user it names. */
export interface ServerEvents {
  account_event: { type: string };
  message_sent: {
    trigger: string;
    model: string;
    effort: string;
    first_message: boolean;
    attachments: number;
    connections: boolean;
    memory: boolean;
    compacted: boolean;
  };
  answer_finished: {
    status: string;
    error_kind: string | null;
    duration_ms: number | null;
    time_to_first_token_ms: number | null;
    tool_calls: number;
    credits: number;
    $ai_trace_id: string;
    $ai_session_id: string;
  };
  answer_rated: { rating: "up" | "down" | "cleared"; $ai_trace_id?: string };
  turn_refused: { reason: string };
  checkout_started: { kind: "plan" | "credit_pack"; product: string };
  /** What they picked in the cancel dialog; never what they wrote. */
  cancel_reason_given: {
    product: string;
    interval: Interval;
    reasons: readonly CancelReason[];
    commented: boolean;
  };
  /** About the invited person. */
  referral_joined: { via: "sign_up" | "code" };
  feature_used: {
    feature:
      | "attachment"
      | "branch"
      | "compact"
      | "connection"
      | "dictation"
      | "export"
      | "gift_code"
      | "mcp_server"
      | "memory"
      | "referral_invite"
      | "search"
      | "share";
  };
}

/**
 * Billing events: stored with the change they describe (`outbox.ts`) and
 * delivered at least once. `revenue` is US cents.
 */
export interface BillingEvents {
  subscription_started: { product: string; interval: Interval };
  subscription_upgraded: { product: string; from: string; interval: Interval };
  subscription_downgraded: {
    product: string;
    from: string;
    interval: Interval;
  };
  subscription_cancel_scheduled: { product: string; interval: Interval };
  subscription_resumed: { product: string; interval: Interval };
  subscription_payment_failed: { product: string; interval: Interval };
  subscription_ended: { product: string; interval: Interval };
  /** One per paid month: a yearly payment is twelve of these. */
  plan_month_paid: RevenueFields & { interval: Interval };
  /** An upgrade in its course: the difference for the time left. */
  plan_month_upgraded: RevenueFields & { interval: Interval };
  /**
   * It ended early (a restarted period, a cancellation at once, a refund):
   * the time not served, negative.
   */
  plan_month_shortened: RevenueFields & { interval: Interval };
  credit_pack_purchased: RevenueFields;
  credit_pack_refunded: RevenueFields;
  /** An invited person's first paid subscription; about them. */
  referral_converted: { product: string; interval: Interval };
}

interface RevenueFields {
  product: string;
  revenue: number;
  currency: "USD";
  subscription_id?: string;
}

/** Sent by the browser: what the user did that the server does not see. */
export interface BrowserEvents {
  upgrade_clicked: { from: "meter" | "chat" };
  buy_credits_clicked: { from: "meter" | "chat" };
}
