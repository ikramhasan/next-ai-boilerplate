import { ConnectionCard } from "@/components/connections/connection-card";
import { ConnectionLogo } from "@/components/connections/connection-logo";
import { ConnectionsPagination } from "@/components/connections/connections-pagination";
import type { StoryFile } from "@/components/storyboard/types";
import {
  BROKEN_LOGO,
  CONNECTION_ITEMS,
  fixtureLogo,
  LONGEST_NAME,
  WORST_CASE_ITEMS,
} from "@/stories/connections-fixtures";
import { later } from "@/stories/pages/auth-story-helpers";

/*
 * One app of the connections catalogue in every status (Connect, Connected
 * with Disconnect behind its menu, No setup needed), the worst-case data
 * the provider's catalogue holds, the logo's fallbacks and the pages.
 * Disconnect resolves after a pause, like the server action.
 */

const disconnect = () => later(true);

function Grid({ children }: { children: React.ReactNode }) {
  return (
    <ul className="grid w-full grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-3">
      {children}
    </ul>
  );
}

function Statuses() {
  return (
    <Grid>
      {[CONNECTION_ITEMS[1], CONNECTION_ITEMS[0], CONNECTION_ITEMS[6]].map(
        (item) =>
          item ? (
            <ConnectionCard
              key={item.slug}
              item={item}
              returnTo="/connections"
              onDisconnect={disconnect}
            />
          ) : null,
      )}
    </Grid>
  );
}

function WorstCase() {
  return (
    <Grid>
      {WORST_CASE_ITEMS.map((item) => (
        <ConnectionCard
          key={item.slug}
          item={item}
          returnTo="/connections"
          onDisconnect={disconnect}
        />
      ))}
    </Grid>
  );
}

function Logos() {
  return (
    <div className="flex flex-wrap items-center gap-4">
      <ConnectionLogo name="Gmail" logoUrl={fixtureLogo("gmail")} size="sm" />
      <ConnectionLogo name="Gmail" logoUrl={fixtureLogo("gmail")} />
      <ConnectionLogo name="Gmail" logoUrl={fixtureLogo("gmail")} size="lg" />
      <ConnectionLogo name="GitHub" logoUrl={fixtureLogo("github")} />
      <ConnectionLogo name="No Logo" logoUrl={null} />
      <ConnectionLogo name="Broken logo" logoUrl={BROKEN_LOGO} />
      <ConnectionLogo name="チャットワーク" logoUrl={null} />
      <ConnectionLogo name="🚀 Rocket" logoUrl={null} />
      <ConnectionLogo name={LONGEST_NAME} logoUrl={null} size="lg" />
    </div>
  );
}

function Pages() {
  return (
    <div className="flex w-full flex-col gap-6">
      {[
        { page: 1, pageCount: 2 },
        { page: 5, pageCount: 72 },
        { page: 72, pageCount: 72 },
      ].map(({ page, pageCount }) => (
        <ConnectionsPagination
          key={`${page}-${pageCount}`}
          page={page}
          pageCount={pageCount}
          hrefFor={(target) =>
            target === 1 ? "/connections" : `/connections?page=${target}`
          }
          onPage={() => undefined}
        />
      ))}
    </div>
  );
}

export const stories: StoryFile = {
  description:
    "An app in the connections catalogue: logo (initials when there is none or it fails), name, a three-line description with More, and its action by status.",
  layout: "padded",
  stories: [
    { name: "Statuses", render: Statuses },
    { name: "Worst case", render: WorstCase },
    { name: "Logos", render: Logos },
    { name: "Pagination", render: Pages },
  ],
};
