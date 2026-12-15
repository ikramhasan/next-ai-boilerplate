import { AdminEventList } from "@/components/admin/admin-event";
import { AdminUserCreditsPanel } from "@/components/admin/admin-user-credits";
import {
  AdminRunsTable,
  AdminUserProfile,
  AdminUserSecurity,
} from "@/components/admin/admin-user-detail";
import { AdminUserTabs } from "@/components/admin/admin-user-tabs";
import type { StoryFile } from "@/components/storyboard/types";
import { Widget, WidgetContent } from "@/components/ui/widget";
import type { AdminUserCredits } from "@/lib/admin/user-detail";
import {
  ADMIN_NOW,
  adminOnlyCredits,
  demoCredits,
  demoEvents,
  demoRows,
  detailFor,
  fakeUserCreditsHandlers,
  noGrantCredits,
  worstCredits,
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

/** 1000% markup on the first run, nothing charged on the last. */
function hugeCredits(
  run: { costNanoUsd: number; creditMicros: number },
  index: number,
): number {
  if (index === 0) {
    return run.costNanoUsd * 10_000 * 1.1;
  }
  return index === 5 ? 0 : run.creditMicros * 10_000;
}

function Frame({ children }: { children: React.ReactNode }) {
  return <div className="flex w-full max-w-5xl flex-col gap-4">{children}</div>;
}

const WORST_TARGET = {
  id: at(worstRows, 0).id,
  name: at(worstRows, 0).name,
  email: at(worstRows, 0).email,
  admin: false,
};

function Credits({
  credits,
  target = {
    id: at(demoRows, 0).id,
    name: "Ada Lovelace",
    email: "ada@example.com",
    admin: false,
  },
  disabledReason = null,
}: {
  credits: AdminUserCredits;
  target?: { id: string; name: string; email: string; admin: boolean };
  disabledReason?: string | null;
}) {
  return (
    <Frame>
      <AdminUserCreditsPanel
        credits={credits}
        target={target}
        signupCreditMicros={500_000_000}
        adminEmail="grace@navy.example"
        disabledReason={disabledReason}
        now={ADMIN_NOW}
        handlers={fakeUserCreditsHandlers(credits.balance.remainingMicros)}
      />
    </Frame>
  );
}

export const stories: StoryFile = {
  description:
    "The parts of one account's admin page: who and what state (with the ban), its credits (balance, grants, the adjustment: password `admin`), its runs (metadata only: no message text; conversations are read on the separate, audited chat pages, see Admin User Chats), its devices and sign-in events, and the admin actions about it. Times are fixed for the stories.",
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
      name: "Runs, huge amounts",
      render: () => (
        <Frame>
          <AdminRunsTable
            runs={{
              ...demo.runs,
              rows: demo.runs.rows.map((run, index) => ({
                ...run,
                totalTokens: run.totalTokens * 1000,
                costNanoUsd: run.costNanoUsd * 10_000,
                // 1000% markup on the first; 0 credits (an admin's run
                // before credits existed) on the last.
                creditMicros: hugeCredits(run, index),
              })),
            }}
            now={ADMIN_NOW}
          />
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
      name: "Credits",
      render: () => <Credits credits={demoCredits} />,
    },
    {
      name: "Credits, worst case",
      render: () => <Credits credits={worstCredits} target={WORST_TARGET} />,
    },
    {
      name: "Credits, sign-up credits not given yet",
      render: () => <Credits credits={noGrantCredits} />,
    },
    {
      name: "Credits, added before first use",
      render: () => <Credits credits={adminOnlyCredits} />,
    },
    {
      name: "Credits, an admin's account",
      render: () => (
        <Credits
          credits={{
            ...demoCredits,
            balance: {
              grantedMicros: 500_000_000,
              usedMicros: 812_340_000,
              remainingMicros: -312_340_000,
            },
          }}
          target={{
            id: at(demoRows, 1).id,
            name: "Grace Hopper",
            email: "grace@navy.example",
            admin: true,
          }}
          disabledReason="Admins' credits can't be changed here (they are never stopped for credits)."
        />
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
              credits: <p className="text-sm">Credits</p>,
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
