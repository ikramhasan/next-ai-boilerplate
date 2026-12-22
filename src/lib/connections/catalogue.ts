import { log } from "@/lib/log";
import "server-only";
import {
  and,
  asc,
  count,
  eq,
  ilike,
  inArray,
  ne,
  notInArray,
  or,
  type SQL,
  sql,
} from "drizzle-orm";
import { db } from "@/db/client";
import { connectionToolkit } from "@/db/schema/connection";
import { ownAccounts } from "./accounts";
import { getBackend } from "./backend";
import {
  clampPage,
  clampPageSize,
  containsPattern,
  normaliseQuery,
  pageCountOf,
} from "./catalogue-query";
import type { CatalogueItem } from "./composio-schemas";
import { connectionsSource } from "./config";
import { CATALOGUE_MIN_KEEP_RATIO } from "./limits";
import {
  authKindOf,
  isProviderToolkit,
  logoUrlOf,
  PROVIDER_TOOLKIT_PATTERN,
} from "./toolkit-rules";
import type {
  ConnectionSource,
  ConnectionStatus,
  ConnectionsFilter,
  ConnectionToolkit,
  ToolkitAuthKind,
} from "./types";

/*
 * Our copy of Composio's catalogue (`connection_toolkit`): synced daily by
 * the scheduler and once on first use, then searched and paged locally.
 * Each backend keeps its own copy (`source`): a mock sync never touches
 * Composio's rows, and only the active backend's rows are ever read.
 */

const ofSource = (source: ConnectionSource) =>
  eq(connectionToolkit.source, source);

/**
 * The rows users may see: this backend's, without the provider's own
 * toolkits (`isProviderToolkit`; the same rule in SQL).
 */
function visible(source: ConnectionSource): SQL {
  return and(
    ofSource(source),
    sql`${connectionToolkit.slug} !~* ${PROVIDER_TOOLKIT_PATTERN.source}`,
  ) as SQL;
}

/** Serialises catalogue writers across every process on the database. */
const lockCatalogue = (tx: Pick<typeof db, "execute">) =>
  tx.execute(sql`select pg_advisory_xact_lock(hashtext('connection_toolkit'))`);

const WRITE_CHUNK = 500;

type Transaction = Parameters<Parameters<typeof db.transaction>[0]>[0];

/**
 * Write a complete catalogue: upsert every toolkit, then delete those
 * Composio no longer lists, unless the list is suspiciously short (a
 * truncated answer must not wipe the table). One transaction: readers see
 * the old catalogue or the new one, never half of each.
 */
async function writeCatalogue(
  tx: Transaction,
  source: ConnectionSource,
  items: CatalogueItem[],
) {
  const syncedAt = new Date();
  const rows = items.map((item, index) => ({
    source,
    slug: item.slug,
    name: item.name,
    description: item.description,
    logoUrl: logoUrlOf(item.logo),
    categories: item.categories,
    authKind: authKindOf(item),
    toolsCount: item.toolsCount,
    usageRank: index,
    syncedAt,
  }));
  const [held] = await tx
    .select({ total: count() })
    .from(connectionToolkit)
    .where(ofSource(source));
  const before = held?.total ?? 0;
  for (let start = 0; start < rows.length; start += WRITE_CHUNK) {
    await tx
      .insert(connectionToolkit)
      .values(rows.slice(start, start + WRITE_CHUNK))
      .onConflictDoUpdate({
        target: [connectionToolkit.source, connectionToolkit.slug],
        set: {
          name: sql`excluded.name`,
          description: sql`excluded.description`,
          logoUrl: sql`excluded.logo_url`,
          categories: sql`excluded.categories`,
          authKind: sql`excluded.auth_kind`,
          toolsCount: sql`excluded.tools_count`,
          usageRank: sql`excluded.usage_rank`,
          syncedAt: sql`excluded.synced_at`,
        },
      });
  }
  if (rows.length < before * CATALOGUE_MIN_KEEP_RATIO) {
    log.warn(
      `[connections] catalogue sync returned ${rows.length} toolkits for ${before} held; removed none`,
    );
    return { upserted: rows.length, removed: 0 };
  }
  const removed = await tx
    .delete(connectionToolkit)
    .where(
      and(
        ofSource(source),
        notInArray(
          connectionToolkit.slug,
          rows.map((row) => row.slug),
        ),
      ),
    )
    .returning({ slug: connectionToolkit.slug });
  return { upserted: rows.length, removed: removed.length };
}

/**
 * Fetch the whole catalogue from Composio and store it. A failed fetch
 * (any page) throws before anything is written.
 */
export async function syncCatalogue(): Promise<{
  upserted: number;
  removed: number;
}> {
  const source = connectionsSource();
  const items = await getBackend().listCatalogue();
  if (items.length === 0) {
    throw new Error("Composio returned an empty catalogue; nothing changed.");
  }
  return db.transaction(async (tx) => {
    await lockCatalogue(tx);
    return writeCatalogue(tx, source, items);
  });
}

/**
 * Make sure there is a catalogue: sync once when the table is empty.
 * Concurrent first callers wait for one sync instead of each running one.
 */
export async function ensureCatalogue(): Promise<void> {
  const source = connectionsSource();
  if (await hasCatalogue(db, source)) {
    return;
  }
  await db.transaction(async (tx) => {
    await lockCatalogue(tx);
    if (await hasCatalogue(tx, source)) {
      return;
    }
    const items = await getBackend().listCatalogue();
    if (items.length === 0) {
      throw new Error("Composio returned an empty catalogue.");
    }
    await writeCatalogue(tx, source, items);
  });
}

async function hasCatalogue(
  tx: Pick<typeof db, "select">,
  source: ConnectionSource,
) {
  const [row] = await tx
    .select({ slug: connectionToolkit.slug })
    .from(connectionToolkit)
    .where(ofSource(source))
    .limit(1);
  return row !== undefined;
}

/**
 * A page of the catalogue for the user: searchable toolkits only (never
 * `unavailable`), name and slug matches before description matches, then
 * most used first. The user's connection status comes from one Composio
 * call.
 */
export async function listToolkits({
  userId,
  query,
  page,
  pageSize,
  filter = "all",
}: {
  userId: string;
  query?: string;
  page?: number;
  pageSize?: number;
  filter?: ConnectionsFilter;
}): Promise<{
  items: ConnectionToolkit[];
  total: number;
  page: number;
  pageCount: number;
}> {
  await ensureCatalogue();
  const size = clampPageSize(pageSize);
  const connected = await connectedSince(userId);
  if (filter === "connected" && connected.size === 0) {
    return { items: [], total: 0, page: 1, pageCount: 1 };
  }

  const term = normaliseQuery(query);
  const pattern = term ? containsPattern(term) : null;
  const connectedSlugs = [...connected.keys()];
  // An app connected before it became unavailable stays listed, so it can
  // still be seen and disconnected.
  const listable =
    connectedSlugs.length > 0
      ? or(
          ne(connectionToolkit.authKind, "unavailable"),
          inArray(connectionToolkit.slug, connectedSlugs),
        )
      : ne(connectionToolkit.authKind, "unavailable");
  const conditions: SQL[] = [visible(connectionsSource())];
  if (listable) {
    conditions.push(listable);
  }
  if (pattern) {
    const match = or(
      ilike(connectionToolkit.name, pattern),
      ilike(connectionToolkit.slug, pattern),
      ilike(connectionToolkit.description, pattern),
    );
    if (match) {
      conditions.push(match);
    }
  }
  if (filter === "connected") {
    conditions.push(inArray(connectionToolkit.slug, connectedSlugs));
  }
  const where = and(...conditions);

  const [counted] = await db
    .select({ total: count() })
    .from(connectionToolkit)
    .where(where);
  const total = counted?.total ?? 0;
  const pageCount = pageCountOf(total, size);
  const current = clampPage(page, pageCount);

  const order: SQL[] = [
    asc(connectionToolkit.usageRank),
    asc(connectionToolkit.slug),
  ];
  if (pattern) {
    order.unshift(
      sql`case when ${connectionToolkit.name} ilike ${pattern} or ${connectionToolkit.slug} ilike ${pattern} then 0 else 1 end`,
    );
  }
  const rows = await db
    .select({
      slug: connectionToolkit.slug,
      name: connectionToolkit.name,
      description: connectionToolkit.description,
      logoUrl: connectionToolkit.logoUrl,
      authKind: connectionToolkit.authKind,
      categories: connectionToolkit.categories,
    })
    .from(connectionToolkit)
    .where(where)
    .orderBy(...order)
    .limit(size)
    .offset((current - 1) * size);

  return {
    items: rows.map((row) => {
      const since = connected.get(row.slug) ?? null;
      return {
        ...row,
        status: statusOf(row.authKind, since),
        connectedAt: since,
      };
    }),
    total,
    page: current,
    pageCount,
  };
}

function statusOf(
  authKind: ToolkitAuthKind,
  connectedAt: string | null,
): ConnectionStatus {
  if (connectedAt !== null) {
    return "connected";
  }
  return authKind === "none" ? "ready" : "not-connected";
}

/** Toolkit slug → time of the user's oldest active account for it. */
async function connectedSince(userId: string): Promise<Map<string, string>> {
  const accounts = await ownAccounts(userId, { statuses: ["ACTIVE"] });
  const since = new Map<string, string>();
  for (const account of accounts) {
    const slug = account.toolkit.slug;
    const known = since.get(slug);
    if (known === undefined || account.created_at < known) {
      since.set(slug, account.created_at);
    }
  }
  return since;
}

/**
 * One toolkit of our catalogue (any auth kind), or null; the provider's
 * own toolkits are null like a missing one.
 */
export async function getToolkit(slug: string) {
  if (isProviderToolkit(slug)) {
    return null;
  }
  const [row] = await db
    .select({
      slug: connectionToolkit.slug,
      name: connectionToolkit.name,
      description: connectionToolkit.description,
      logoUrl: connectionToolkit.logoUrl,
      authKind: connectionToolkit.authKind,
      categories: connectionToolkit.categories,
      toolsCount: connectionToolkit.toolsCount,
    })
    .from(connectionToolkit)
    .where(
      and(ofSource(connectionsSource()), eq(connectionToolkit.slug, slug)),
    );
  return row ?? null;
}
