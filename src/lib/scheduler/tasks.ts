import "server-only";
import { cleanupUnattachedAttachments } from "@/lib/attachments/cleanup";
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
];
