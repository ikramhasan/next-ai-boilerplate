import { sql } from "drizzle-orm";
import {
  check,
  index,
  integer,
  jsonb,
  pgTable,
  text,
} from "drizzle-orm/pg-core";
// Relative, not `@/`: drizzle-kit loads schema files without tsconfig paths.
import { primaryId, timestamptz } from "../columns";

const KINDS = ["event", "delete-person"] as const;

/**
 * What must reach the analytics provider even if the process dies
 * (`src/lib/analytics/outbox.ts`): billing events, written in the
 * transaction that changed the subscription, and the deletion of a person,
 * written by a trigger on `user` when the account is deleted. A row is
 * removed once delivered.
 *
 * `distinct_id` is the user's id without a reference: the deletion outlives
 * the user. The same trigger removes the user's undelivered events.
 */
export const analyticsOutbox = pgTable(
  "analytics_outbox",
  {
    /** Also the event's id at the provider, which drops a repeat. */
    id: primaryId(),
    kind: text({ enum: KINDS }).notNull(),
    distinctId: text().notNull(),
    /** Null for a deletion. */
    event: text(),
    properties: jsonb().$type<Record<string, unknown>>().notNull().default({}),
    occurredAt: timestamptz().notNull().defaultNow(),
    attempts: integer().notNull().default(0),
    nextAttemptAt: timestamptz().notNull().defaultNow(),
  },
  (table) => [
    index("analytics_outbox_next_attempt_idx").on(table.nextAttemptAt),
    index("analytics_outbox_distinct_id_idx").on(table.distinctId),
    check(
      "analytics_outbox_kind_check",
      sql`${table.kind} in ('event', 'delete-person')`,
    ),
    check(
      "analytics_outbox_event_check",
      sql`(${table.kind} = 'event') = (${table.event} is not null)`,
    ),
  ],
);
