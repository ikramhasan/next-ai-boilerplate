import { useState } from "react";
import {
  ConnectionCallbackSkeleton,
  ConnectionCallbackView,
} from "@/components/connections/connection-callback-view";
import type { ConnectionCardItem } from "@/components/connections/connection-card";
import {
  ConnectionsCatalogue,
  type ConnectionsCatalogueProps,
  type ConnectionsList,
} from "@/components/connections/connections-catalogue";
import {
  ConnectionsPageFrame,
  ConnectionsSkeleton,
} from "@/components/connections/connections-page";
import type { StoryFile } from "@/components/storyboard/types";
import {
  type ConnectionsListState,
  DEFAULT_CONNECTIONS_STATE,
} from "@/lib/connections/filters";
import {
  CONNECTION_ITEMS,
  fixtureLogo,
  WORST_CASE_ITEMS,
} from "@/stories/connections-fixtures";
import { AppStoryFrame } from "@/stories/fixtures/app-story-frame";
import { later } from "@/stories/pages/auth-story-helpers";

/*
 * The /connections page and the pages around connecting an app, inside the
 * app frame, fed from fixtures: loading, a full page, searching (the cards
 * stay, dimmed), no results, nothing connected, the provider down, a
 * refused connect, worst-case data, and the callback page's outcomes.
 * Search, the switch and the pages work locally; nothing reaches the
 * server.
 */

function filterItems(items: ConnectionCardItem[], state: ConnectionsListState) {
  const term = state.q.toLowerCase();
  return items.filter(
    (item) =>
      (state.filter === "all" || item.status === "connected") &&
      (!term ||
        item.name.toLowerCase().includes(term) ||
        item.description.toLowerCase().includes(term)),
  );
}

/** A catalogue that searches and filters its fixture locally. */
function LocalCatalogue({
  items,
  initial = DEFAULT_CONNECTIONS_STATE,
  total,
  pageCount = 1,
  pending = false,
  error = false,
  notice = null,
}: {
  items: ConnectionCardItem[];
  initial?: ConnectionsListState;
  /** Overrides the count (a long catalogue with one page shown). */
  total?: number;
  pageCount?: number;
  pending?: boolean;
  error?: boolean;
  notice?: ConnectionsCatalogueProps["notice"];
}) {
  const [state, setState] = useState(initial);
  const shown = filterItems(items, state);
  const list: ConnectionsList | null = error
    ? null
    : {
        items: shown,
        total: total ?? shown.length,
        page: state.page,
        pageCount,
      };
  return (
    <ConnectionsCatalogue
      state={state}
      list={list}
      pending={pending}
      notice={notice}
      hrefFor={(next) =>
        next.page > 1 ? `/connections?page=${next.page}` : "/connections"
      }
      onNavigate={(next) => setState(next)}
      onRetry={() => undefined}
      onDisconnect={() => later(true)}
    />
  );
}

function Page({ children }: { children: React.ReactNode }) {
  return (
    <AppStoryFrame>
      <ConnectionsPageFrame>{children}</ConnectionsPageFrame>
    </AppStoryFrame>
  );
}

const MANY = [...CONNECTION_ITEMS, ...CONNECTION_ITEMS, ...CONNECTION_ITEMS]
  .slice(0, 24)
  .map((item, index) => ({ ...item, slug: `${item.slug}-${index}` }));

export const stories: StoryFile = {
  description:
    "The connections catalogue (search, All / Connected, pages, connect and disconnect) and the page the provider sends the browser back to.",
  layout: "fullscreen",
  stories: [
    {
      name: "Loading",
      render: () => (
        <Page>
          <ConnectionsSkeleton />
        </Page>
      ),
    },
    {
      name: "Populated",
      render: () => (
        <Page>
          <LocalCatalogue items={MANY} total={1734} pageCount={73} />
        </Page>
      ),
    },
    {
      name: "Searching",
      description:
        "The next results are loading: the current cards stay, dimmed.",
      render: () => (
        <Page>
          <LocalCatalogue
            items={CONNECTION_ITEMS}
            initial={{ ...DEFAULT_CONNECTIONS_STATE, q: "google" }}
            pending
          />
        </Page>
      ),
    },
    {
      name: "No results",
      render: () => (
        <Page>
          <LocalCatalogue
            items={CONNECTION_ITEMS}
            initial={{
              ...DEFAULT_CONNECTIONS_STATE,
              q: "an app nobody has ever heard of 🚀",
            }}
          />
        </Page>
      ),
    },
    {
      name: "Nothing connected",
      render: () => (
        <Page>
          <LocalCatalogue
            items={CONNECTION_ITEMS.filter(
              (item) => item.status !== "connected",
            )}
            initial={{ ...DEFAULT_CONNECTIONS_STATE, filter: "connected" }}
          />
        </Page>
      ),
    },
    {
      name: "Provider down",
      render: () => (
        <Page>
          <LocalCatalogue items={[]} error />
        </Page>
      ),
    },
    {
      name: "Connect refused",
      render: () => (
        <Page>
          <LocalCatalogue
            items={CONNECTION_ITEMS}
            notice={{ kind: "unavailable", name: "Google Docs" }}
          />
        </Page>
      ),
    },
    {
      name: "Worst case",
      render: () => (
        <Page>
          <LocalCatalogue
            items={WORST_CASE_ITEMS}
            initial={{ ...DEFAULT_CONNECTIONS_STATE, page: 9999 }}
            total={2_399_976}
            pageCount={99_999}
            notice={{
              kind: "not-connectable",
              name: WORST_CASE_ITEMS[0]?.name ?? null,
            }}
          />
        </Page>
      ),
    },
    {
      name: "Callback: connected, back to the catalogue",
      render: () => (
        <AppStoryFrame>
          <ConnectionCallbackView
            result="success"
            toolkit={{
              slug: "googledocs",
              name: "Google Docs",
              logoUrl: fixtureLogo("googledocs"),
            }}
            returnTo="/connections"
            announce={false}
          />
        </AppStoryFrame>
      ),
    },
    {
      name: "Callback: connected in a new tab",
      render: () => (
        <AppStoryFrame>
          <ConnectionCallbackView
            result="success"
            toolkit={{
              slug: "googledocs",
              name: "Google Docs",
              logoUrl: fixtureLogo("googledocs"),
            }}
            returnTo={null}
            announce={false}
          />
        </AppStoryFrame>
      ),
    },
    {
      name: "Callback: not connected",
      render: () => (
        <AppStoryFrame>
          <ConnectionCallbackView
            result="failed"
            toolkit={{
              slug: "northwind",
              name: WORST_CASE_ITEMS[0]?.name ?? "",
              logoUrl: null,
            }}
            returnTo="/connections"
            announce={false}
          />
        </AppStoryFrame>
      ),
    },
    {
      name: "Callback: could not check",
      render: () => (
        <AppStoryFrame>
          <ConnectionCallbackView
            result="unverified"
            toolkit={null}
            returnTo={null}
            announce={false}
          />
        </AppStoryFrame>
      ),
    },
    {
      name: "Callback: loading",
      render: () => (
        <AppStoryFrame>
          <ConnectionCallbackSkeleton />
        </AppStoryFrame>
      ),
    },
  ],
};
