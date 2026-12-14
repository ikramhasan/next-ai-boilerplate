import { useState } from "react";
import { AdminTableSkeleton } from "@/components/admin/admin-skeletons";
import {
  type AdminUserListData,
  type AdminUsersColumns,
  AdminUsersTable,
} from "@/components/admin/admin-users-table";
import type { StoryFile } from "@/components/storyboard/types";
import type { AdminUserFilters } from "@/lib/admin/filters";
import {
  ADMIN_NOW,
  defaultFilters,
  demoRows,
  listOf,
  narrowedFilters,
  worstRows,
} from "@/stories/admin-fixtures";

/** The table with its filters held locally (the rows stay the fixture). */
function Table({
  list,
  columns = "accounts",
  filters: initial = defaultFilters,
  pending = false,
}: {
  list: AdminUserListData;
  columns?: AdminUsersColumns;
  filters?: AdminUserFilters;
  pending?: boolean;
}) {
  const [filters, setFilters] = useState(initial);
  return (
    <div className="w-full max-w-6xl">
      <AdminUsersTable
        list={list}
        filters={filters}
        columns={columns}
        now={ADMIN_NOW.getTime()}
        pending={pending}
        onChange={setFilters}
        hrefFor={(next) => `?page=${next.page}`}
      />
    </div>
  );
}

export const stories: StoryFile = {
  description:
    "The admin's users list: one component with two column sets (accounts on the users page, usage on the usage page). In the app it is server-filtered through the URL; here the filters change locally and the rows stay. On phones the table scrolls sideways with the person pinned.",
  layout: "padded",
  stories: [
    {
      name: "Accounts",
      render: () => (
        <Table list={listOf(demoRows, { total: 1284, pageCount: 52 })} />
      ),
    },
    {
      name: "Usage columns",
      render: () => (
        <Table
          columns="usage"
          list={listOf(demoRows, { total: 1284, pageCount: 52, page: 7 })}
          filters={{ ...defaultFilters, sort: "spend", page: 7 }}
        />
      ),
    },
    {
      name: "Worst case",
      render: () => (
        <Table
          list={listOf(worstRows, {
            total: 12_345_678,
            pageCount: 123_457,
            page: 61_000,
            pageSize: 100,
          })}
          filters={narrowedFilters}
        />
      ),
    },
    {
      name: "Worst case, usage",
      render: () => <Table columns="usage" list={listOf(worstRows)} />,
    },
    {
      name: "Loading next page",
      render: () => (
        <Table
          list={listOf(demoRows, { total: 1284, pageCount: 52 })}
          pending
        />
      ),
    },
    {
      name: "No match",
      render: () => <Table list={listOf([])} filters={narrowedFilters} />,
    },
    { name: "No users", render: () => <Table list={listOf([])} /> },
    {
      name: "Past the last page",
      render: () => (
        <Table list={listOf([], { total: 30, page: 9, pageCount: 2 })} />
      ),
    },
    {
      name: "One user",
      render: () => <Table list={listOf(demoRows.slice(0, 1))} />,
    },
    {
      name: "Skeleton",
      render: () => (
        <div className="w-full max-w-6xl">
          <AdminTableSkeleton />
        </div>
      ),
    },
  ],
};
