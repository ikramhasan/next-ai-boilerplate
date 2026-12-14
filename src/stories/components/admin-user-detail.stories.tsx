import { AdminEventList } from "@/components/admin/admin-event";
import {
  AdminRunsTable,
  AdminUserProfile,
  AdminUserSecurity,
} from "@/components/admin/admin-user-detail";
import { AdminUserTabs } from "@/components/admin/admin-user-tabs";
import type { StoryFile } from "@/components/storyboard/types";
import { Widget, WidgetContent } from "@/components/ui/widget";
import {
  ADMIN_NOW,
  demoEvents,
  demoRows,
  detailFor,
  worstEvents,
  worstRows,
} from "@/stories/admin-fixtures";

function at<T>(rows: readonly T[], index: number): T {
  const row = rows[index];
  if (row === undefined) {
    throw new Error(`No fixture row ${index}`);
  }
  return row;
}

const demo = detailFor(at(demoRows, 0));
const banned = detailFor(at(demoRows, 2));
const worst = detailFor(at(worstRows, 0), {
  sessions: { active: 0, latest: null, list: [] },
  runs: { rows: [], total: 0, page: 1, pageSize: 20, pageCount: 1 },
  authEvents: { rows: [], total: 0, page: 1, pageSize: 20, pageCount: 1 },
});
const worstBanned = detailFor(at(worstRows, 1));

function Frame({ children }: { children: React.ReactNode }) {
  return <div className="flex w-full max-w-5xl flex-col gap-4">{children}</div>;
}

export const stories: StoryFile = {
  description:
    "The parts of one account's admin page: who and what state (with the ban), its runs (metadata only, never message text), its devices and sign-in events, and the admin actions about it. Times are fixed for the stories.",
  layout: "padded",
  stories: [
    {
      name: "Profile",
      render: () => (
        <Frame>
          <AdminUserProfile detail={demo} now={ADMIN_NOW} />
        </Frame>
      ),
    },
    {
      name: "Profile, banned",
      render: () => (
        <Frame>
          <AdminUserProfile detail={banned} now={ADMIN_NOW} />
        </Frame>
      ),
    },
    {
      name: "Profile, worst case",
      render: () => (
        <Frame>
          <AdminUserProfile detail={worst} now={ADMIN_NOW} />
          <AdminUserProfile detail={worstBanned} now={ADMIN_NOW} />
        </Frame>
      ),
    },
    {
      name: "Runs",
      render: () => (
        <Frame>
          <AdminRunsTable runs={demo.runs} now={ADMIN_NOW} />
        </Frame>
      ),
    },
    {
      name: "No runs",
      render: () => (
        <Frame>
          <AdminRunsTable runs={worst.runs} now={ADMIN_NOW} />
        </Frame>
      ),
    },
    {
      name: "Security",
      render: () => (
        <Frame>
          <AdminUserSecurity
            sessions={demo.sessions}
            events={demo.authEvents}
            now={ADMIN_NOW}
          />
        </Frame>
      ),
    },
    {
      name: "Security, nothing",
      render: () => (
        <Frame>
          <AdminUserSecurity
            sessions={worst.sessions}
            events={worst.authEvents}
            now={ADMIN_NOW}
          />
        </Frame>
      ),
    },
    {
      name: "Admin activity",
      render: () => (
        <Frame>
          <Widget>
            <WidgetContent>
              <AdminEventList
                events={[...demoEvents, ...worstEvents]}
                now={ADMIN_NOW}
              />
            </WidgetContent>
          </Widget>
        </Frame>
      ),
    },
    {
      name: "Tabs",
      render: () => (
        <Frame>
          <AdminUserTabs
            initial="runs"
            counts={{ runs: 46, activity: 2 }}
            panels={{
              usage: <p className="text-sm">Usage dashboard</p>,
              runs: <AdminRunsTable runs={demo.runs} now={ADMIN_NOW} />,
              security: (
                <AdminUserSecurity
                  sessions={demo.sessions}
                  events={demo.authEvents}
                  now={ADMIN_NOW}
                />
              ),
              activity: <AdminEventList events={demoEvents} now={ADMIN_NOW} />,
            }}
          />
        </Frame>
      ),
    },
  ],
};
