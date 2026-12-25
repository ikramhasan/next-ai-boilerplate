import "server-only";
import { deliverOutbox } from "@/lib/analytics/outbox";
import { cleanupUnattachedAttachments } from "@/lib/attachments/cleanup";
import {
  pruneSignInDevices,
  sendDueSignInAlerts,
} from "@/lib/auth/sign-in-devices";
import { settleDueAllowances } from "@/lib/billing/allowance";
import { billingEnabled } from "@/lib/billing/config";
import { processDueEvents, pruneEvents } from "@/lib/billing/events";
import {
  checkDuePackOrders,
  sweepPackRefunds,
} from "@/lib/billing/packs-store";
import {
  applyDuePendingChanges,
  endSubscriptionsOfBannedUsers,
  sweepSubscriptions,
  syncOverdueSubscriptions,
} from "@/lib/billing/reconcile";
import { syncCatalogue } from "@/lib/connections/catalogue";
import { connectionsEnabled } from "@/lib/connections/config";
import { settleDueMeters } from "@/lib/connections/metering";
import { settleDueReferrals } from "@/lib/referrals/due";
import { pruneSyncTombstones } from "@/lib/sync/server/prune";
import { resumeTranscriptions } from "@/lib/transcription/worker";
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
    // Attached recordings whose transcription no server works on: one that
    // died or stopped mid-way, or a file the provider still has
    // (src/lib/transcription/worker.ts). Starts the work, never waits.
    name: "transcriptions",
    intervalMs: MINUTE,
    leaseMs: 5 * MINUTE,
    retryMs: MINUTE,
    run: async () => {
      const started = await resumeTranscriptions();
      return started === 0 ? "" : `carried on with ${started} transcription(s)`;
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
    // What connected apps used and no answer charged yet: an answer that
    // was stopped, a server that died, code left running in a sandbox
    // (src/lib/connections/metering.ts).
    name: "connections-metering",
    intervalMs: MINUTE,
    leaseMs: 10 * MINUTE,
    retryMs: MINUTE,
    run: async () => {
      if (!connectionsEnabled()) {
        return "skipped: connections are off";
      }
      const read = await settleDueMeters();
      return read === 0 ? "" : `read the usage of ${read} session(s)`;
    },
  },
  {
    // Billing's minute-by-minute work (src/lib/billing/): webhook events
    // not finished yet, subscriptions whose paid period ended without our
    // hearing what came next, months of credits that ended or began, plan
    // changes waiting for a period's end, credit pack checkouts not paid
    // yet as far as we know, and inviters' rewards whose hold is over. Every tick, so none of them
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
      const packs = await checkDuePackOrders();
      const referrals = await settleDueReferrals();
      return events + overdue + settled + changes + packs + referrals === 0
        ? ""
        : `${events} event(s), ${overdue} overdue subscription(s) asked about, ${settled} user(s) settled, ${changes} plan change(s) sent, ${packs} pack checkout(s) asked about, ${referrals} referral(s) settled`;
    },
  },
  {
    // Every subscription compared with the provider, and every recent
    // credit pack's payment read again: what a lost webhook left wrong is
    // right again within a day.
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
      const packs = await sweepPackRefunds();
      return `${sweep.seen} seen, ${sweep.written} written, ${sweep.refetched} refetched, ${sweep.missing.length} missing, ${sweep.failed} failed, ${banned} ended for bans, ${pruned} old event(s) removed, ${packs} pack payment(s) read`;
    },
  },
  {
    // Billing events and person deletions waiting for the analytics
    // provider (src/lib/analytics/outbox.ts).
    name: "analytics-outbox",
    intervalMs: MINUTE,
    leaseMs: 5 * MINUTE,
    retryMs: MINUTE,
    run: async () => {
      const delivered = await deliverOutbox();
      return delivered === 0 ? "" : `delivered ${delivered} item(s)`;
    },
  },
  {
    // New sign-in emails that were held back, or not accepted at first
    // (src/lib/auth/sign-in-devices.ts).
    name: "sign-in-alerts",
    intervalMs: MINUTE,
    leaseMs: 10 * MINUTE,
    retryMs: MINUTE,
    run: async () => {
      const handled = await sendDueSignInAlerts();
      return handled === 0 ? "" : `${handled} new sign-in email(s) due`;
    },
  },
  {
    // Devices nobody signed in from since their cookie ran out.
    name: "sign-in-devices-prune",
    intervalMs: 24 * 60 * MINUTE,
    leaseMs: 30 * MINUTE,
    retryMs: 30 * MINUTE,
    run: async () => `removed ${await pruneSignInDevices()} device(s)`,
  },
  {
    // Tombstones of chats deleted more than 30 days ago, from the local
    // replicas' change feed (src/lib/sync/server/prune.ts).
    name: "sync-prune",
    intervalMs: 24 * 60 * MINUTE,
    leaseMs: 30 * MINUTE,
    retryMs: 30 * MINUTE,
    run: async () => {
      const removed = await pruneSyncTombstones();
      return `removed ${removed} tombstone(s)`;
    },
  },
];
