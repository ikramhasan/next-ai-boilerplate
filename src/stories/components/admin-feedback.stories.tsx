import { useState } from "react";
import {
  AdminFeedback,
  type AdminFeedbackListData,
  type AdminFeedbackListRow,
} from "@/components/admin/admin-feedback";
import { AdminUserFeedbackLink } from "@/components/admin/admin-user-detail";
import type { StoryFile } from "@/components/storyboard/types";
import {
  type AdminFeedbackFilters,
  parseAdminFeedbackFilters,
} from "@/lib/admin/filters";
import {
  ADMIN_NOW,
  demoFeedback,
  worstFeedback,
} from "@/stories/admin-fixtures";

const USER_ID = "0193b2a4-0000-7000-8000-000000000001";

function list(
  rows: AdminFeedbackListRow[],
  patch: Partial<AdminFeedbackListData> = {},
): AdminFeedbackListData {
  const up = rows.filter((row) => row.rating === "up").length;
  return {
    rows,
    total: rows.length,
    totals: { up, down: rows.length - up },
    filterUser: null,
    page: 1,
    pageSize: 25,
    pageCount: 1,
    ...patch,
  };
}

/** Filters apply locally to the fixture rows; in the app they live in the URL. */
function Feedback({
  data,
  initial = {},
  serverSide = false,
}: {
  data: AdminFeedbackListData;
  initial?: Record<string, string>;
  /** Show `data` as given (a page of a long list) instead of filtering it. */
  serverSide?: boolean;
}) {
  const [filters, setFilters] = useState<AdminFeedbackFilters>(() =>
    parseAdminFeedbackFilters(initial),
  );
  const matching = data.rows.filter(
    (row) =>
      (!filters.note || row.comment !== null) &&
      (!filters.user || row.user.id === filters.user) &&
      (!filters.q ||
        `${row.user.name} ${row.user.email}`
          .toLowerCase()
          .includes(filters.q.toLowerCase())),
  );
  const up = matching.filter((row) => row.rating === "up").length;
  const rows = matching.filter(
    (row) => !filters.rating || row.rating === filters.rating,
  );
  const shown: AdminFeedbackListData = serverSide
    ? { ...data, page: filters.page }
    : {
        ...data,
        rows,
        total: rows.length,
        totals: { up, down: matching.length - up },
      };
  return (
    <div className="w-full max-w-6xl">
      <AdminFeedback
        list={shown}
        filters={filters}
        now={ADMIN_NOW}
        onChange={setFilters}
        hrefFor={(next) => `?page=${next.page}`}
      />
    </div>
  );
}

export const stories: StoryFile = {
  description:
    "Users' ratings of answers for admins: the thumb, the note (clamped, Show all reads the rest in place), who, which model, when. Nothing else of the conversation is shown here; each row opens the chat at the rated answer (that view is recorded in the audit log, so rows never prefetch). Filters: rating (with counts), note, a name or email search, and one account (a removable chip). Also the link card on a user's page.",
  layout: "padded",
  stories: [
    { name: "Demo", render: () => <Feedback data={list(demoFeedback)} /> },
    {
      name: "Worst case",
      description:
        "A 2,000-character note with no spaces, Japanese, emoji, Arabic, a one-letter and an emoji name, a blank name, a retired model id, no model, and 25 rows on the first of 120 pages.",
      render: () => (
        <Feedback
          serverSide
          data={list(worstFeedback, {
            total: 3_000,
            totals: { up: 2_316, down: 684 },
            pageCount: 120,
          })}
        />
      ),
    },
    {
      name: "No feedback yet",
      render: () => <Feedback data={list([])} />,
    },
    {
      name: "Nothing matches",
      description: "Every filter on, nothing left.",
      render: () => (
        <Feedback
          data={list(demoFeedback)}
          initial={{ rating: "down", note: "1", q: "grace" }}
        />
      ),
    },
    {
      name: "One account",
      description: "From a user's page (`?user=`): the chip names them.",
      render: () => (
        <Feedback
          data={list(demoFeedback, {
            filterUser: {
              id: "0193b2a4-0000-7000-8000-000000000002",
              name: "Grace Hopper",
              email: "grace@navy.example",
              image: null,
            },
          })}
          initial={{ user: "0193b2a4-0000-7000-8000-000000000002" }}
        />
      ),
    },
    {
      name: "An account that no longer exists",
      render: () => (
        <Feedback
          data={list(demoFeedback)}
          initial={{ user: "0193b2a4-0000-7000-8000-0000000000ff" }}
        />
      ),
    },
    {
      name: "Past the last page",
      render: () => (
        <Feedback
          serverSide
          data={list([], {
            total: 12,
            totals: { up: 8, down: 4 },
            page: 9,
          })}
          initial={{ page: "9" }}
        />
      ),
    },
    {
      name: "Link on the user page",
      render: () => (
        <div className="grid w-full max-w-5xl gap-3 sm:grid-cols-2">
          <AdminUserFeedbackLink userId={USER_ID} up={1_204} down={311} />
          <AdminUserFeedbackLink userId={USER_ID} up={1} down={0} />
          <AdminUserFeedbackLink userId={USER_ID} up={0} down={0} />
        </div>
      ),
    },
  ],
};
