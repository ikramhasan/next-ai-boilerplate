import "server-only";
import { cleanupUnattachedAttachments } from "@/lib/attachments/cleanup";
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
];
