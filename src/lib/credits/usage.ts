import "server-only";
import { sql } from "drizzle-orm";
import { db } from "@/db/client";
import { charge, chat, run } from "@/db/schema/chat";
import {
  type CreditUsage,
  type CreditUsageSource,
  topSources,
  USAGE_DAYS,
} from "./usage-types";

/*
 * What a user's credits paid for over the last `USAGE_DAYS` days, for their
 * own Usage page (`/settings/usage`): credits per calendar day in their time
 * zone, and per chat. Read per request from the ledger (`charge`: model
 * calls and tool requests), filtered by the session user's id. Credits
 * only: nothing here returns dollars, prices, token counts or models.
 *
 * A charge whose run was deleted with its chat has no chat any more: those
 * are summed as one "deleted chats" source. A dictation session and a
 * recording's transcription never had one, and are told apart by the
 * call's purpose.
 */

/**
 * The window starts at midnight `USAGE_DAYS - 1` days before `now`'s day, in
 * `timeZone`: `start` is that local midnight as a `timestamp` (no zone),
 * `since` the same instant. Both queries take the same `now`, so a request
 * across midnight cannot give the chart and the list different windows.
 */
function windowStart(timeZone: string, now: Date) {
  const start = sql`(date_trunc('day', ${now.toISOString()}::timestamptz at time zone ${timeZone}) - make_interval(days => ${USAGE_DAYS - 1}))`;
  return { start, since: sql`(${start} at time zone ${timeZone})` };
}

/** Postgres's "time zone not recognized" (`invalid_parameter_value`). */
function isUnknownTimeZone(error: unknown): boolean {
  for (let cause = error; cause instanceof Error; cause = cause.cause) {
    if ((cause as { code?: unknown }).code === "22023") {
      return true;
    }
  }
  return false;
}

/**
 * `timeZone` is a canonical IANA name the caller checked against the
 * runtime's zones; if this Postgres's own zone data lacks it (older tzdata),
 * the page falls back to UTC instead of failing.
 */
export async function getCreditUsage(
  userId: string,
  timeZone: string,
  now: Date = new Date(),
): Promise<CreditUsage> {
  try {
    return await readCreditUsage(userId, timeZone, now);
  } catch (error) {
    if (timeZone !== "UTC" && isUnknownTimeZone(error)) {
      return readCreditUsage(userId, "UTC", now);
    }
    throw error;
  }
}

async function readCreditUsage(
  userId: string,
  timeZone: string,
  now: Date,
): Promise<CreditUsage> {
  const { start, since } = windowStart(timeZone, now);
  const [dayRows, sourceRows] = await Promise.all([
    db.execute<{ day: string; micros: string }>(sql`
      with used as (
        select date_trunc('day', ${charge.createdAt} at time zone ${timeZone}) as day,
          sum(${charge.creditMicros}) as micros
        from ${charge}
        where ${charge.userId} = ${userId} and ${charge.createdAt} >= ${since}
        group by 1
      )
      select to_char(series.day, 'YYYY-MM-DD') as day,
        coalesce(used.micros, 0)::text as micros
      from generate_series(${start}, ${start} + make_interval(days => ${USAGE_DAYS - 1}), interval '1 day') as series(day)
      left join used on used.day = series.day
      order by series.day
    `),
    db.execute<{
      kind: CreditUsageSource["kind"];
      chat_id: string | null;
      title: string | null;
      micros: string;
    }>(sql`
      select
        case
          when ${charge.purpose} in ('dictation', 'transcription') then ${charge.purpose}
          when ${chat.id} is null then 'deleted'
          else 'chat'
        end as kind,
        ${chat.id} as chat_id,
        ${chat.title} as title,
        sum(${charge.creditMicros})::text as micros
      from ${charge}
      left join ${run} on ${run.id} = ${charge.runId}
      left join ${chat} on ${chat.id} = ${run.chatId} and ${chat.userId} = ${userId}
      where ${charge.userId} = ${userId} and ${charge.createdAt} >= ${since}
      group by 1, 2, 3
      having sum(${charge.creditMicros}) > 0
      order by sum(${charge.creditMicros}) desc, 2
    `),
  ]);

  const days = dayRows.rows.map((row) => ({
    day: row.day,
    creditMicros: Number(row.micros),
  }));
  const all: CreditUsageSource[] = sourceRows.rows.map((row) =>
    row.kind === "chat" && row.chat_id
      ? {
          kind: "chat",
          chatId: row.chat_id,
          title: row.title,
          creditMicros: Number(row.micros),
        }
      : {
          kind:
            row.kind === "dictation" || row.kind === "transcription"
              ? row.kind
              : "deleted",
          creditMicros: Number(row.micros),
        },
  );
  return {
    days,
    totalMicros: days.reduce((sum, day) => sum + day.creditMicros, 0),
    sources: topSources(all),
  };
}
