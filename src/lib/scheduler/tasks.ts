import "server-only";
import { cleanupUnattachedAttachments } from "@/lib/attachments/cleanup";
import { settleDueAllowances } from "@/lib/billing/allowance";
import { billingEnabled } from "@/lib/billing/config";
import { processDueEvents, pruneEvents } from "@/lib/billing/events";
import {
  applyDuePendingChanges,
  endSubscriptionsOfBannedUsers,
  sweepSubscriptions,
  syncOverdueSubscriptions,
} from "@/lib/billing/reconcile";
import { syncCatalogue } from "@/lib/connections/catalogue";
import { connectionsEnabled } from "@/lib/connections/config";
import type { ScheduledTaskDefinition } from "./scheduler";

const MINUTE = 60_000;

/** Every recurring task the server runs (see `scheduler.ts`). */
export const TASKS: readonly ScheduledTaskDefinition[] = [
  {
    // Uploads never attached to a message, older than a day.
    name: "attachments-cleanup",
    intervalMs: 60 * MINUTE,
    leaseMs: 15 * MINUTE,
    retryMs: 5 * MINUTE,
    run: async () => {
      const removed = await cleanupUnattachedAttachments();
      return `removed ${removed} unattached attachment(s)`;
    },
  },
  {
    // Our copy of Composio's toolkit catalogue (src/lib/connections/).
    name: "connections-catalogue-sync",
    intervalMs: 24 * 60 * MINUTE,
    leaseMs: 15 * MINUTE,
    retryMs: 30 * MINUTE,
    run: async () => {
      if (!connectionsEnabled()) {
        return "skipped: connections are off";
      }
      const { upserted, removed } = await syncCatalogue();
      return `synced ${upserted} toolkit(s), removed ${removed}`;
    },
  },
  {
    // Billing's minute-by-minute work (src/lib/billing/): webhook events
    // not finished yet, subscriptions whose paid period ended without our
    // hearing what came next, months of credits that ended or began, and
    // plan changes waiting for a period's end. Every tick, so none of them
    // is ever more than a minute late.
    name: "billing-work",
    intervalMs: MINUTE,
    leaseMs: 10 * MINUTE,
    retryMs: MINUTE,
    run: async () => {
      if (!billingEnabled()) {
        return "skipped: billing is off";
      }
      const events = await processDueEvents();
      const overdue = await syncOverdueSubscriptions();
      const settled = await settleDueAllowances();
      const changes = await applyDuePendingChanges();
      return events + overdue + settled + changes === 0
        ? ""
        : `${events} event(s), ${overdue} overdue subscription(s) asked about, ${settled} user(s) settled, ${changes} plan change(s) sent`;
    },
  },
  {
    // Every subscription compared with the provider: what a lost webhook
    // left wrong is right again within a day.
    name: "billing-reconcile",
    intervalMs: 24 * 60 * MINUTE,
    leaseMs: 60 * MINUTE,
    retryMs: 30 * MINUTE,
    run: async () => {
      if (!billingEnabled()) {
        return "skipped: billing is off";
      }
      const sweep = await sweepSubscriptions();
      const banned = await endSubscriptionsOfBannedUsers();
      const pruned = await pruneEvents();
      return `${sweep.seen} seen, ${sweep.written} written, ${sweep.refetched} refetched, ${sweep.missing.length} missing, ${sweep.failed} failed, ${banned} ended for bans, ${pruned} old event(s) removed`;
    },
  },
];
