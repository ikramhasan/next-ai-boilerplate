import { useState } from "react";
import {
  type AdminAuditListData,
  AdminAuditLog,
} from "@/components/admin/admin-audit-log";
import type { StoryFile } from "@/components/storyboard/types";
import {
  type AdminEventFilters,
  parseAdminEventFilters,
} from "@/lib/admin/filters";
import {
  ADMIN_NOW,
  demoActors,
  demoEvents,
  worstEvents,
} from "@/stories/admin-fixtures";

function Log({
  list,
  filters: initial = parseAdminEventFilters({}),
  targetLabel = null,
  pending = false,
}: {
  list: AdminAuditListData;
  filters?: AdminEventFilters;
  targetLabel?: string | null;
  pending?: boolean;
}) {
  const [filters, setFilters] = useState(initial);
  return (
    <div className="w-full max-w-6xl">
      <AdminAuditLog
        list={list}
        filters={filters}
        actors={demoActors}
        targetLabel={targetLabel}
        now={ADMIN_NOW.getTime()}
        pending={pending}
        onChange={setFilters}
        hrefFor={(next) => `?page=${next.page}`}
      />
    </div>
  );
}

function listOf(
  rows: AdminAuditListData["rows"],
  patch: Partial<AdminAuditListData> = {},
): AdminAuditListData {
  return {
    rows,
    total: rows.length,
    page: 1,
    pageSize: 25,
    pageCount: 1,
    ...patch,
  };
}

export const stories: StoryFile = {
  description:
    "The admin audit log: who did what to whom and when, with the details that matter (a ban's reason and end, a cap's before → after). Filters are held locally here; in the app they live in the URL.",
  layout: "padded",
  stories: [
    {
      name: "Demo",
      render: () => (
        <Log list={listOf(demoEvents, { total: 125, pageCount: 5 })} />
      ),
    },
    {
      name: "Worst case",
      render: () => (
        <Log
          list={listOf(worstEvents, {
            total: 9_876_543,
            pageCount: 395_062,
            page: 1_234,
          })}
          filters={parseAdminEventFilters({
            action: "user.ban",
            actor: "01a27465-0000-7000-8000-999999999999",
            target: "01a27465-0000-7000-8000-000000000003",
            from: "2026-01-01",
            to: "2026-12-14",
          })}
          targetLabel="bartholomew.fitzgerald@northwind-industries-holdings.example.com"
        />
      ),
    },
    {
      name: "Loading",
      render: () => <Log list={listOf(demoEvents)} pending />,
    },
    {
      name: "No match",
      render: () => (
        <Log
          list={listOf([])}
          filters={parseAdminEventFilters({ action: "admin.revoke" })}
        />
      ),
    },
    { name: "Nothing logged", render: () => <Log list={listOf([])} /> },
  ],
};
