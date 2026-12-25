import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { getTranslations } from "next-intl/server";
import { Suspense } from "react";
import { ConnectionsCatalogueContainer } from "@/components/connections/connections-catalogue-container";
import {
  ConnectionsPageFrame,
  ConnectionsSkeleton,
} from "@/components/connections/connections-page";
import { ServerListContainer } from "@/components/mcp/server-list-container";
import { Skeleton } from "@/components/ui/skeleton";
import { requireUser } from "@/lib/auth/session";
import { getToolkit, listToolkits } from "@/lib/connections/catalogue";
import { connectionsEnabled } from "@/lib/connections/config";
import { ConnectionsUpstreamError } from "@/lib/connections/errors";
import {
  CONNECTIONS_PAGE_SIZE,
  connectionsHref,
  parseConnectionsState,
} from "@/lib/connections/filters";
import { parseConnectNotice } from "@/lib/connections/requests";
import { log } from "@/lib/log";
import { mcpCallbackUrl, mcpServersEnabled } from "@/lib/mcp/config";
import { listServers } from "@/lib/mcp/store";

export async function generateMetadata(): Promise<Metadata> {
  const t = await getTranslations("metadata");
  return { title: t("connections") };
}

/**
 * The catalogue of apps a user can connect, searched and paged on the
 * server (`listToolkits`); its state is the URL (`filters.ts`). Per
 * request: the user, the list and their connection statuses stream in
 * behind <Suspense>, and the frame above them prerenders.
 */
export default function ConnectionsPage(
  props: PageProps<"/[locale]/connections">,
) {
  return (
    <ConnectionsPageFrame>
      <Suspense fallback={<ServersSkeleton />}>
        <Servers {...props} />
      </Suspense>
      <Suspense fallback={<ConnectionsSkeleton />}>
        <Catalogue {...props} />
      </Suspense>
    </ConnectionsPageFrame>
  );
}

/** The size of the heading and one row. */
function ServersSkeleton() {
  return (
    <div aria-hidden className="flex flex-col gap-3">
      <div className="flex h-9 items-center justify-between">
        <Skeleton className="h-4 w-28" />
        <Skeleton className="h-8 w-28 rounded-3xl" />
      </div>
      <Skeleton className="h-5 w-64 max-w-full" />
    </div>
  );
}

/** The user's own MCP servers (`src/lib/mcp/`), above the apps. */
async function Servers({ searchParams }: PageProps<"/[locale]/connections">) {
  const { signin } = await searchParams;
  const user = await requireUser("/connections");
  if (!mcpServersEnabled()) {
    return null;
  }
  return (
    <ServerListContainer
      servers={await listServers(user.id)}
      redirectUrl={mcpCallbackUrl()}
      expired={signin === "expired"}
    />
  );
}

async function Catalogue({ searchParams }: PageProps<"/[locale]/connections">) {
  const params = await searchParams;
  const state = parseConnectionsState(params);
  const user = await requireUser(connectionsHref(state));
  if (!connectionsEnabled()) {
    if (!mcpServersEnabled()) {
      notFound();
    }
    // Only the user's own servers here: no apps to list.
    return null;
  }
  const parsedNotice = parseConnectNotice(params.notice, params.toolkit);

  let list: Awaited<ReturnType<typeof listToolkits>> | null = null;
  try {
    list = await listToolkits({
      userId: user.id,
      query: state.q,
      page: state.page,
      pageSize: CONNECTIONS_PAGE_SIZE,
      filter: state.filter,
    });
  } catch (error) {
    // The provider (or the first catalogue sync) failed: a calm notice
    // with a retry instead of the error page. Logged, never shown.
    log.error(
      error instanceof ConnectionsUpstreamError
        ? "[connections] the provider failed; catalogue not loaded"
        : "[connections] catalogue failed to load",
      error,
    );
  }

  const noticeToolkit =
    parsedNotice?.toolkit && list
      ? await getToolkit(parsedNotice.toolkit)
      : null;

  return (
    <ConnectionsCatalogueContainer
      // The page a too-large `?page=` was clamped to.
      state={list ? { ...state, page: list.page } : state}
      list={
        list && {
          items: list.items.map((item) => ({
            slug: item.slug,
            name: item.name,
            description: item.description,
            logoUrl: item.logoUrl,
            status: item.status,
          })),
          total: list.total,
          page: list.page,
          pageCount: list.pageCount,
        }
      }
      notice={
        parsedNotice
          ? { kind: parsedNotice.notice, name: noticeToolkit?.name ?? null }
          : null
      }
    />
  );
}
