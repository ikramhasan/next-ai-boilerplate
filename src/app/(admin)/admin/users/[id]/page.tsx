import { notFound } from "next/navigation";
import { Suspense } from "react";
import { AdminEventList } from "@/components/admin/admin-event";
import { AdminPage } from "@/components/admin/admin-page";
import { AdminUserSkeleton } from "@/components/admin/admin-skeletons";
import { AdminUserActions } from "@/components/admin/admin-user-actions";
import { AdminUserCreditsPanel } from "@/components/admin/admin-user-credits";
import {
  AdminRunsTable,
  AdminUserProfile,
  AdminUserSecurity,
} from "@/components/admin/admin-user-detail";
import { AdminUserTabs } from "@/components/admin/admin-user-tabs";
import {
  Empty,
  EmptyDescription,
  EmptyHeader,
  EmptyTitle,
} from "@/components/ui/empty";
import { Widget, WidgetContent } from "@/components/ui/widget";
import { UsageDashboard } from "@/components/usage/usage-dashboard";
import { parseAdminUserDetail, parseAdminUserTab } from "@/lib/admin/filters";
import { getAppSettings } from "@/lib/admin/settings";
import { getAdminUser } from "@/lib/admin/user-detail";
import { requireAdmin } from "@/lib/auth/session";

/**
 * One account (`getAdminUser`): who, its usage, credits, runs, security,
 * and actions.
 */
export default function AdminUserPage(props: PageProps<"/admin/users/[id]">) {
  // Per request: the admin check and the data stream in behind <Suspense>.
  return (
    <Suspense fallback={<AdminUserSkeleton />}>
      <AdminUserPageContent {...props} />
    </Suspense>
  );
}

async function AdminUserPageContent({
  params,
  searchParams,
}: PageProps<"/admin/users/[id]">) {
  const { id } = await params;
  const admin = await requireAdmin(`/admin/users/${id}`);
  const query = await searchParams;
  const options = parseAdminUserDetail(query);
  const now = new Date();
  const [detail, settings] = await Promise.all([
    getAdminUser(admin, id, options, now),
    getAppSettings(admin),
  ]);
  if (!detail) {
    notFound();
  }
  const { user } = detail;
  // The server refuses these too (`mutations.ts`); say why up front.
  let disabledReason: string | null = null;
  if (user.id === admin.user.id) {
    disabledReason =
      "This is your own account. Another admin has to make changes to it.";
  } else if (user.admin) {
    disabledReason =
      "Admins can't be banned or limited here. Revoke their admin access with pnpm admin:revoke first.";
  }
  return (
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
          adminEmail={admin.user.email}
          disabledReason={disabledReason}
        />
      }
    >
      <AdminUserProfile detail={detail} now={now} />
      <AdminUserTabs
        initial={parseAdminUserTab(query.tab)}
        counts={{
          runs: detail.runs.total,
          activity: detail.adminEvents.length,
        }}
        panels={{
          usage: (
            <UsageDashboard
              range={options.range}
              summary={detail.usage}
              today={detail.today}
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
              signupCreditMicros={settings.signupCreditMicros}
              adminEmail={admin.user.email}
              disabledReason={
                disabledReason &&
                (user.admin
                  ? "Admins' credits can't be changed here (they are never stopped for credits)."
                  : disabledReason)
              }
              now={now}
            />
          ),
          runs: <AdminRunsTable runs={detail.runs} now={now} />,
          security: (
            <AdminUserSecurity
              sessions={detail.sessions}
              events={detail.authEvents}
              now={now}
            />
          ),
          activity: (
            <Widget>
              <WidgetContent>
                {detail.adminEvents.length === 0 ? (
                  <Empty size="sm">
                    <EmptyHeader>
                      <EmptyTitle>No admin actions</EmptyTitle>
                      <EmptyDescription>
                        Bans, sign-outs, cap and credit changes on this account
                        will show here.
                      </EmptyDescription>
                    </EmptyHeader>
                  </Empty>
                ) : (
                  <AdminEventList
                    events={detail.adminEvents}
                    now={now}
                    linkTargets={false}
                  />
                )}
              </WidgetContent>
            </Widget>
          ),
        }}
      />
    </AdminPage>
  );
}
