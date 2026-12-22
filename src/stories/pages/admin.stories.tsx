import { useState } from "react";
import { AdminAuditLog } from "@/components/admin/admin-audit-log";
import { AdminCreditSettings } from "@/components/admin/admin-credit-settings";
import { AdminFeedback } from "@/components/admin/admin-feedback";
import { AdminNeedsTwoFactor } from "@/components/admin/admin-needs-two-factor";
import { AdminOverviewView } from "@/components/admin/admin-overview";
import { AdminPage, AdminSection } from "@/components/admin/admin-page";
import { AdminPasskeyDialog } from "@/components/admin/admin-passkey-dialog";
import { AdminRevenueView } from "@/components/admin/admin-revenue";
import { AdminRevenueRange } from "@/components/admin/admin-revenue-range";
import { AdminLimits, AdminList } from "@/components/admin/admin-settings";
import { AdminShell } from "@/components/admin/admin-shell";
import {
  AdminAuditSkeleton,
  AdminFeedbackSkeleton,
  AdminOverviewSkeleton,
  AdminRevenueSkeleton,
  AdminSettingsSkeleton,
  AdminUserSkeleton,
  AdminUsersSkeleton,
} from "@/components/admin/admin-skeletons";
import { AdminSwitches } from "@/components/admin/admin-switches";
import {
  AdminNeedsPasskey,
  AdminUnlock,
} from "@/components/admin/admin-unlock";
import { AdminUserActions } from "@/components/admin/admin-user-actions";
import { AdminUserCreditsPanel } from "@/components/admin/admin-user-credits";
import {
  AdminRunsTable,
  AdminUserProfile,
  AdminUserSecurity,
} from "@/components/admin/admin-user-detail";
import { AdminUserTabs } from "@/components/admin/admin-user-tabs";
import { AdminUsersTable } from "@/components/admin/admin-users-table";
import type { StoryFile } from "@/components/storyboard/types";
import { UsageDashboard } from "@/components/usage/usage-dashboard";
import {
  type AdminUserFilters,
  parseAdminEventFilters,
  parseAdminFeedbackFilters,
} from "@/lib/admin/filters";
import {
  ADMIN_NOW,
  defaultFilters,
  demoActors,
  demoEvents,
  demoFeedback,
  demoOverview,
  demoRows,
  detailFor,
  emptyOverview,
  fakeCreditSettingsHandlers,
  fakeUserCreditsHandlers,
  listOf,
  withCredits,
  worstCredits,
  worstOverview,
  worstRows,
} from "@/stories/admin-fixtures";
import {
  demoRevenue,
  demoRevenueHeadline,
  emptyRevenue,
} from "@/stories/revenue-fixtures";
import { typicalMonth } from "@/stories/usage-fixtures";

const ADMIN = {
  name: "Grace Hopper",
  email: "grace@navy.example",
  image: null,
};

function Shell({
  href,
  children,
}: {
  href: string;
  children: React.ReactNode;
}) {
  return (
    <AdminShell
      user={ADMIN}
      billing
      activeHref={href}
      onSignOut={() => Promise.resolve()}
      prefetch={false}
    >
      {children}
    </AdminShell>
  );
}

function Overview({
  overview = demoOverview,
  switches = { signupsEnabled: true, chatEnabled: true },
  events = demoEvents,
  revenue = demoRevenueHeadline,
}: {
  overview?: typeof demoOverview;
  switches?: { signupsEnabled: boolean; chatEnabled: boolean };
  events?: typeof demoEvents;
  revenue?: typeof demoRevenueHeadline | null;
}) {
  return (
    <Shell href="/admin">
      <AdminPage
        title="Overview"
        description="How many people use the app, how much it costs, and what changed."
      >
        <AdminOverviewView
          overview={overview}
          events={events.map((event) => ({
            ...event,
            createdAt: new Date(event.createdAt),
            userAgent: null,
            liveChatId: event.liveChatId ?? null,
          }))}
          switches={switches}
          revenue={revenue}
          now={ADMIN_NOW}
        />
      </AdminPage>
    </Shell>
  );
}

function Revenue({ revenue = demoRevenue }: { revenue?: typeof demoRevenue }) {
  return (
    <Shell href="/admin/revenue">
      <AdminPage
        title="Revenue"
        actions={
          <AdminRevenueRange
            range={{ preset: "12m" }}
            firstDay={revenue.window.firstDay}
            lastDay={revenue.window.lastDay}
          />
        }
      >
        <AdminRevenueView revenue={revenue} />
      </AdminPage>
    </Shell>
  );
}

function Users() {
  const [filters, setFilters] = useState(defaultFilters);
  return (
    <Shell href="/admin/users">
      <AdminPage
        title="Users"
        description="Find an account by name, email, status or spend."
      >
        <AdminUsersTable
          list={listOf([...demoRows, ...worstRows], {
            total: 1284,
            pageCount: 129,
            pageSize: 10,
          })}
          filters={filters}
          columns="accounts"
          now={ADMIN_NOW.getTime()}
          onChange={setFilters}
          hrefFor={(next) => `?page=${next.page}`}
        />
      </AdminPage>
    </Shell>
  );
}

function Usage() {
  const [filters, setFilters] = useState<AdminUserFilters>({
    ...defaultFilters,
    sort: "spend" as const,
  });
  return (
    <Shell href="/admin/usage">
      <AdminPage
        title="Usage"
        description="What everyone together spent on the model."
      >
        <UsageDashboard
          {...typicalMonth}
          summary={withCredits(typicalMonth.summary)}
        />
        <AdminSection id="usage-users" title="By user" className="pt-2">
          <AdminUsersTable
            list={listOf(demoRows, { total: 868, pageCount: 35 })}
            filters={filters}
            columns="usage"
            now={ADMIN_NOW.getTime()}
            onChange={setFilters}
            hrefFor={(next) => `?page=${next.page}`}
          />
        </AdminSection>
      </AdminPage>
    </Shell>
  );
}

function User({
  worst = false,
  tab = "usage",
}: {
  worst?: boolean;
  tab?: "usage" | "credits";
}) {
  const user = (worst ? worstRows[1] : demoRows[2]) ?? demoRows[0];
  if (!user) {
    return null;
  }
  const detail = detailFor(user, worst ? { credits: worstCredits } : undefined);
  return (
    <Shell href="/admin/users">
      <AdminPage
        title={user.name.trim() || user.email}
        crumbs={[{ label: "Users", href: "/admin/users" }]}
        actions={
          <AdminUserActions
            target={{
              id: user.id,
              name: user.name,
              email: user.email,
              banned: user.ban !== null,
              sessions: detail.sessions.active,
              customCapNanoUsd: user.customCapNanoUsd,
              defaultCapNanoUsd: detail.defaultCapNanoUsd,
            }}
            disabledReason={null}
          />
        }
      >
        <AdminUserProfile detail={detail} now={ADMIN_NOW} />
        <AdminUserTabs
          initial={tab}
          counts={{
            runs: detail.runs.total,
            activity: detail.adminEvents.length,
          }}
          panels={{
            usage: (
              <UsageDashboard
                {...typicalMonth}
                summary={withCredits(typicalMonth.summary)}
              />
            ),
            credits: (
              <AdminUserCreditsPanel
                credits={detail.credits}
                target={{
                  id: user.id,
                  name: user.name,
                  email: user.email,
                  admin: user.admin,
                }}
                signupCreditMicros={500_000_000}
                adminEmail={ADMIN.email}
                disabledReason={null}
                now={ADMIN_NOW}
                handlers={fakeUserCreditsHandlers(
                  detail.credits.balance.remainingMicros,
                )}
              />
            ),
            runs: <AdminRunsTable runs={detail.runs} now={ADMIN_NOW} />,
            security: (
              <AdminUserSecurity
                sessions={detail.sessions}
                events={detail.authEvents}
                now={ADMIN_NOW}
              />
            ),
            activity: null,
          }}
        />
      </AdminPage>
    </Shell>
  );
}

function Audit() {
  const [filters, setFilters] = useState(parseAdminEventFilters({}));
  return (
    <Shell href="/admin/audit">
      <AdminPage
        title="Audit log"
        description="Every change an admin or the CLI made, and every time an admin opened a user's chats, newest first."
      >
        <AdminAuditLog
          list={{
            rows: demoEvents,
            total: 125,
            page: 1,
            pageSize: 25,
            pageCount: 5,
          }}
          filters={filters}
          actors={demoActors}
          targetLabel={null}
          now={ADMIN_NOW.getTime()}
          onChange={setFilters}
          hrefFor={(next) => `?page=${next.page}`}
        />
      </AdminPage>
    </Shell>
  );
}

function Feedback() {
  const [filters, setFilters] = useState(parseAdminFeedbackFilters({}));
  return (
    <Shell href="/admin/feedback">
      <AdminPage
        title="Feedback"
        description="Thumbs up and down on answers, with the notes users wrote, newest first. Open one to read the chat at that answer; that is recorded in the audit log."
      >
        <AdminFeedback
          list={{
            rows: demoFeedback,
            total: 412,
            totals: { up: 301, down: 111 },
            filterUser: null,
            page: filters.page,
            pageSize: 25,
            pageCount: 17,
          }}
          filters={filters}
          now={ADMIN_NOW}
          onChange={setFilters}
          hrefFor={(next) => `?page=${next.page}`}
        />
      </AdminPage>
    </Shell>
  );
}

function Settings() {
  return (
    <Shell href="/admin/settings">
      <AdminPage title="Settings" className="max-w-3xl">
        <AdminSection id="switches" title="Switches">
          <AdminSwitches
            signupsEnabled
            chatEnabled={false}
            updatedAt={ADMIN_NOW}
          />
        </AdminSection>
        <AdminSection id="credits" title="Credits">
          <AdminCreditSettings
            markupBps={10_000}
            markupBpsSetting={10_000}
            signupCreditMicros={500_000_000}
            signupCreditMicrosSetting={null}
            handlers={fakeCreditSettingsHandlers()}
          />
        </AdminSection>
        <AdminSection id="limits" title="Limits">
          <AdminLimits />
        </AdminSection>
        <AdminSection id="admins" title="Admins">
          <AdminList
            admins={demoRows.filter((row) => row.admin)}
            total={1}
            currentUserId={demoRows[1]?.id ?? ""}
          />
        </AdminSection>
      </AdminPage>
    </Shell>
  );
}

export const stories: StoryFile = {
  description:
    "The admin area in its own shell (sidebar on desktop, a sheet from the header button on phones), page by page, with fixtures. Switch the viewport to Mobile for 390px.",
  layout: "fullscreen",
  stories: [
    { name: "Overview", render: () => <Overview /> },
    {
      name: "Overview, switches off",
      render: () => (
        <Overview switches={{ signupsEnabled: false, chatEnabled: false }} />
      ),
    },
    {
      name: "Overview, worst case",
      render: () => <Overview overview={worstOverview} />,
    },
    {
      name: "Overview, brand new app",
      render: () => (
        <Overview overview={emptyOverview} events={[]} revenue={null} />
      ),
    },
    { name: "Users", render: Users },
    { name: "Usage", render: Usage },
    { name: "Revenue", render: () => <Revenue /> },
    {
      name: "Revenue, nobody paying yet",
      render: () => <Revenue revenue={emptyRevenue} />,
    },
    { name: "User", render: () => <User /> },
    { name: "User, worst case", render: () => <User worst /> },
    { name: "User credits", render: () => <User tab="credits" /> },
    {
      name: "User credits, worst case",
      render: () => <User worst tab="credits" />,
    },
    { name: "Feedback", render: Feedback },
    { name: "Audit log", render: Audit },
    { name: "Settings", render: Settings },
    { name: "Needs two-step verification", render: AdminNeedsTwoFactor },
    {
      name: "Unlock with passkey",
      // The check "fails" after a moment, to show the pending and error
      // states without a server.
      render: () => (
        <AdminUnlock
          next="/admin"
          check={() =>
            new Promise((resolve) =>
              setTimeout(() => resolve({ status: "failed" }), 800),
            )
          }
        />
      ),
    },
    {
      name: "Needs a passkey",
      // The password is "accepted" and the browser's prompt "cancelled",
      // to show the dialog's pending and error states without a server.
      render: () => (
        <AdminNeedsPasskey
          next="/admin"
          email="admin@example.com"
          enrol={() =>
            new Promise((resolve) =>
              setTimeout(() => resolve({ ok: true, data: null }), 600),
            )
          }
          addPasskey={async () => ({
            error: { code: "ERROR_CEREMONY_ABORTED", status: 400 },
          })}
        />
      ),
    },
    {
      name: "Unlock dialog",
      // An action found the area locked: the passkey dialog over the page.
      render: () => (
        <AdminPasskeyDialog
          open
          onOpenChange={() => undefined}
          onUnlocked={() => undefined}
          check={() =>
            new Promise((resolve) =>
              setTimeout(() => resolve({ status: "failed" }), 800),
            )
          }
        />
      ),
    },
    {
      name: "Loading overview",
      render: () => (
        <Shell href="/admin">
          <AdminOverviewSkeleton />
        </Shell>
      ),
    },
    {
      name: "Loading revenue",
      render: () => (
        <Shell href="/admin/revenue">
          <AdminRevenueSkeleton />
        </Shell>
      ),
    },
    {
      name: "Loading users",
      render: () => (
        <Shell href="/admin/users">
          <AdminUsersSkeleton />
        </Shell>
      ),
    },
    {
      name: "Loading user",
      render: () => (
        <Shell href="/admin/users">
          <AdminUserSkeleton />
        </Shell>
      ),
    },
    {
      name: "Loading feedback",
      render: () => (
        <Shell href="/admin/feedback">
          <AdminFeedbackSkeleton />
        </Shell>
      ),
    },
    {
      name: "Loading audit log",
      render: () => (
        <Shell href="/admin/audit">
          <AdminAuditSkeleton />
        </Shell>
      ),
    },
    {
      name: "Loading settings",
      render: () => (
        <Shell href="/admin/settings">
          <AdminSettingsSkeleton />
        </Shell>
      ),
    },
  ],
};
