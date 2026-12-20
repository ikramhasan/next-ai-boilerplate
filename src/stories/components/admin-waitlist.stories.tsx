import { useState } from "react";
import {
  AdminWaitlist,
  type AdminWaitlistListData,
  type AdminWaitlistListRow,
} from "@/components/admin/admin-waitlist";
import type { StoryFile } from "@/components/storyboard/types";
import {
  type AdminWaitlistFilters,
  parseAdminWaitlistFilters,
  type WaitlistStatus,
} from "@/lib/admin/filters";
import {
  ADMIN_NOW,
  demoWaitlist,
  fakeWaitlistHandlers,
  worstWaitlist,
} from "@/stories/admin-fixtures";

function statusOf(row: AdminWaitlistListRow): WaitlistStatus {
  if (row.account) {
    return "joined";
  }
  return row.invitedAt ? "invited" : "waiting";
}

/** Filters apply locally to the fixture rows; in the app they live in the URL. */
function Waitlist({
  rows,
  initial = {},
  pages,
  selected,
}: {
  rows: AdminWaitlistListRow[];
  initial?: Record<string, string>;
  /** Pretend the list is this many pages long. */
  pages?: number;
  selected?: readonly string[];
}) {
  const [filters, setFilters] = useState<AdminWaitlistFilters>(() =>
    parseAdminWaitlistFilters(initial),
  );
  const matching = rows.filter(
    (row) => !filters.q || row.email.includes(filters.q.toLowerCase()),
  );
  const counts = { waiting: 0, invited: 0, joined: 0 };
  for (const row of matching) {
    counts[statusOf(row)] += 1;
  }
  const shown = matching.filter((row) => statusOf(row) === filters.status);
  const list: AdminWaitlistListData = {
    rows: shown,
    total: pages ? pages * filters.pageSize : shown.length,
    counts: pages ? { ...counts, waiting: pages * filters.pageSize } : counts,
    page: filters.page,
    pageSize: filters.pageSize,
    pageCount: pages ?? 1,
  };
  return (
    <div className="w-full max-w-4xl">
      <AdminWaitlist
        list={list}
        filters={filters}
        now={ADMIN_NOW}
        adminEmail="admin@example.com"
        handlers={fakeWaitlistHandlers()}
        defaultSelected={selected}
        onChange={setFilters}
        hrefFor={(next) => `?page=${next.page}`}
      />
    </div>
  );
}

export const stories: StoryFile = {
  description:
    "The waitlist for admins: who is waiting (oldest first), who was invited, who joined. Invite one row, a selection, or a typed address; resend or remove from a row. Every change confirms, asks for the password when the server wants it (type `admin`), and toasts.",
  layout: "padded",
  stories: [
    { name: "Waiting", render: () => <Waitlist rows={demoWaitlist} /> },
    {
      name: "Selection",
      render: () => (
        <Waitlist
          rows={demoWaitlist}
          selected={demoWaitlist.slice(0, 2).map((row) => row.id)}
        />
      ),
    },
    {
      name: "Invited",
      render: () => (
        <Waitlist rows={demoWaitlist} initial={{ status: "invited" }} />
      ),
    },
    {
      name: "Joined",
      render: () => (
        <Waitlist rows={demoWaitlist} initial={{ status: "joined" }} />
      ),
    },
    {
      name: "Worst case",
      description:
        "Unbroken 128-character addresses, Bengali and emoji local parts, a five-character address, and the first of 400 pages.",
      render: () => <Waitlist rows={worstWaitlist} pages={400} />,
    },
    { name: "Empty", render: () => <Waitlist rows={[]} /> },
    {
      name: "Nothing matches",
      render: () => <Waitlist rows={demoWaitlist} initial={{ q: "nobody" }} />,
    },
  ],
};
