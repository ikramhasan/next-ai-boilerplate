import "server-only";
import { and, eq, getTableColumns, inArray, sql } from "drizzle-orm";
import { db } from "@/db/client";
import { chat, messageTextVector } from "@/db/schema/chat";
import { chatShare } from "@/db/schema/share";
import { storableText } from "@/lib/storable-text";
import { type ChatSummary, SHARE_PUBLIC, sharingOf, summaryOf } from "./data";
import {
  HIT_END,
  HIT_START,
  parseHeadline,
  SEARCH_QUERY_MAX_LENGTH,
  type SearchMatch,
  toTsQuery,
} from "./search-query";

/*
 * Full-text search over the signed-in user's chats: titles (as before, a
 * case-insensitive substring, or every word of the query) and the text of
 * their messages (the GIN index `message_text_search_idx`, built on
 * `messageTextVector`). Only `text` parts are searched: reasoning, tool
 * inputs and outputs and attachments are not.
 *
 * Results are chats, newest first, active before archived. A chat whose
 * messages matched carries the newest matching message, preferring the
 * branch on screen (opening the result scrolls to it), and a highlighted
 * snippet of it.
 */

export interface ChatSearchResult extends ChatSummary {
  match: SearchMatch | null;
}

const DEFAULT_LIMIT = 25;
/** `ts_headline` parses the whole text it is given; very long text is cut. */
const HEADLINE_MAX_CHARS = 50_000;
const HEADLINE_OPTIONS = `StartSel=${HIT_START}, StopSel=${HIT_END}, MaxWords=18, MinWords=8, ShortWord=0, MaxFragments=1`;

function escapeLike(value: string): string {
  return value.replace(/[\\%_]/g, (char) => `\\${char}`);
}

interface Row extends Record<string, unknown> {
  chat_id: string;
  message_id: string | null;
  role: "user" | "assistant" | null;
  headline: string | null;
  cut_start: boolean | null;
  cut_end: boolean | null;
}

/** Too much is being searched right now, or this search took too long. */
export class SearchBusyError extends Error {
  override name = "SearchBusyError";
}

/** Longest one search may keep Postgres busy. */
const SEARCH_TIMEOUT_MS = 4000;
/** Searches at once in this process, of the pool's ten connections. */
const MAX_SEARCHES = 5;
/** Of one user (typing on starts the next before the last has ended). */
const MAX_SEARCHES_PER_USER = 2;

const searching = new Map<string, number>();

/**
 * `run` with a statement timeout, within the caps on searches at once: a
 * search reads the user's whole history, and enough of them would leave no
 * connection for anyone else.
 */
async function searchSlot<T>(
  userId: string,
  run: (tx: Pick<typeof db, "execute">) => Promise<T>,
): Promise<T> {
  const mine = searching.get(userId) ?? 0;
  const all = [...searching.values()].reduce((sum, count) => sum + count, 0);
  if (mine >= MAX_SEARCHES_PER_USER || all >= MAX_SEARCHES) {
    throw new SearchBusyError();
  }
  searching.set(userId, mine + 1);
  try {
    return await db.transaction(async (tx) => {
      await tx.execute(
        sql`select set_config('statement_timeout', ${String(SEARCH_TIMEOUT_MS)}, true)`,
      );
      return run(tx);
    });
  } catch (error) {
    const cause = (error as { cause?: { code?: unknown } } | null)?.cause;
    // 57014: canceled by the timeout.
    throw cause?.code === "57014" ? new SearchBusyError() : error;
  } finally {
    const left = (searching.get(userId) ?? 1) - 1;
    if (left > 0) {
      searching.set(userId, left);
    } else {
      searching.delete(userId);
    }
  }
}

export async function searchChats(
  userId: string,
  rawQuery: string,
  { limit = DEFAULT_LIMIT }: { limit?: number } = {},
): Promise<ChatSearchResult[]> {
  const query = storableText(rawQuery).trim().slice(0, SEARCH_QUERY_MAX_LENGTH);
  if (!query) {
    return [];
  }
  const tsQuery = toTsQuery(query);
  const pageSize = Math.min(Math.max(limit, 1), 50);
  const titlePattern = `%${escapeLike(query)}%`;
  // Without a searchable word (only punctuation) only titles can match.
  const q = tsQuery
    ? sql`to_tsquery('simple'::regconfig, ${tsQuery})`
    : sql`null::tsquery`;
  const result = await searchSlot(userId, (tx) =>
    tx.execute<Row>(sql`
    with recursive
    hits as (
      select m.chat_id, m.id, m.created_at
      from message m
      join chat c on c.id = m.chat_id
      where c.user_id = ${userId}
        and ${messageTextVector(sql`m.parts`)} @@ ${q}
    ),
    found as (
      select c.id, c.selected_leaf_id, c.archived_at, c.last_message_at
      from chat c
      where c.user_id = ${userId}
        and (
          c.title ilike ${titlePattern} escape '\\'
          or to_tsvector('simple'::regconfig, coalesce(c.title, '')) @@ ${q}
          or c.id in (select chat_id from hits)
        )
      order by (c.archived_at is not null), c.last_message_at desc, c.id desc
      limit ${pageSize}
    ),
    path as (
      select m.id, m.parent_id, 0 as depth
      from message m
      join found f on m.id = f.selected_leaf_id
      union all
      select m.id, m.parent_id, path.depth + 1
      from message m
      join path on m.id = path.parent_id
      where path.depth < 10000
    ),
    best as (
      select distinct on (h.chat_id) h.chat_id, h.id
      from hits h
      join found f on f.id = h.chat_id
      order by h.chat_id, (h.id in (select id from path)) desc,
        h.created_at desc, h.id desc
    ),
    texts as (
      select b.chat_id, b.id, m.role,
        translate(
          coalesce((
            select string_agg(t, E'\\n')
            from jsonb_array_elements_text(
              jsonb_path_query_array(m.parts, '$[*] ? (@.type == "text").text')
            ) t
          ), ''),
          E'\\x01\\x02', ''
        ) as body
      from best b
      join message m on m.id = b.id
    ),
    snippets as (
      select chat_id, id, role, body,
        ts_headline('simple'::regconfig, left(body, ${HEADLINE_MAX_CHARS}), ${q},
          ${HEADLINE_OPTIONS}) as headline
      from texts
    ),
    -- Cut flags ignore the spaces and punctuation at either end:
    -- ts_headline starts and ends on a word.
    edges as (
      select chat_id, id, role, headline,
        regexp_replace(regexp_replace(body, '^[[:space:][:punct:]]+', ''),
          '[[:space:][:punct:]]+$', '') as body,
        regexp_replace(regexp_replace(translate(headline, E'\\x01\\x02', ''),
          '^[[:space:][:punct:]]+', ''), '[[:space:][:punct:]]+$', '') as plain
      from snippets
    )
    select f.id as chat_id, s.id as message_id, s.role, s.headline,
      not starts_with(s.body, s.plain) as cut_start,
      right(s.body, length(s.plain)) <> s.plain as cut_end
    from found f
    left join edges s on s.chat_id = f.id
    order by (f.archived_at is not null), f.last_message_at desc, f.id desc
  `),
  );
  const rows = result.rows;
  if (rows.length === 0) {
    return [];
  }
  const chats = await db
    .select({ ...getTableColumns(chat), sharePublic: SHARE_PUBLIC })
    .from(chat)
    .leftJoin(chatShare, eq(chatShare.chatId, chat.id))
    .where(
      and(
        eq(chat.userId, userId),
        inArray(
          chat.id,
          rows.map((row) => row.chat_id),
        ),
      ),
    );
  const byId = new Map(chats.map((row) => [row.id, row]));
  return rows.flatMap((row) => {
    const found = byId.get(row.chat_id);
    if (!found) {
      // Deleted between the two queries.
      return [];
    }
    const { sharePublic, ...chatRow } = found;
    return [
      {
        ...summaryOf(chatRow, sharingOf(sharePublic)),
        match:
          row.message_id && row.role && row.headline !== null
            ? {
                messageId: row.message_id,
                role: row.role,
                snippet: parseHeadline(row.headline, {
                  cutStart: row.cut_start ?? false,
                  cutEnd: row.cut_end ?? false,
                }),
              }
            : null,
      },
    ];
  });
}
