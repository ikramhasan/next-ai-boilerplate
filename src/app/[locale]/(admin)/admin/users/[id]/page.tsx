import { notFound } from "next/navigation";
import { getTranslations } from "next-intl/server";
import { Suspense } from "react";
import { AdminEventList } from "@/components/admin/admin-event";
import { AdminPage } from "@/components/admin/admin-page";
import { AdminUserSkeleton } from "@/components/admin/admin-skeletons";
import { AdminUserActions } from "@/components/admin/admin-user-actions";
import { AdminUserCreditsPanel } from "@/components/admin/admin-user-credits";
import {
  AdminRunsTable,
  AdminUserChatsLink,
  AdminUserFeedbackLink,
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
import { countAdminUserFeedback } from "@/lib/admin/feedback";
import { parseAdminUserDetail, parseAdminUserTab } from "@/lib/admin/filters";
import { getAppSettings } from "@/lib/admin/settings";
import { getAdminUser } from "@/lib/admin/user-detail";
import { withSearchParams } from "@/lib/auth/redirect";
import { requireAdmin } from "@/lib/auth/session";

/**
 * One account (`getAdminUser`): who, its usage, credits, runs, security,
 * and actions.
 */
export default function AdminUserPage(
  props: PageProps<"/[locale]/admin/users/[id]">,
) {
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
}: PageProps<"/[locale]/admin/users/[id]">) {
  const { id } = await params;
  const query = await searchParams;
  const admin = await requireAdmin(
    withSearchParams(`/admin/users/${id}`, query),
  );
  const t = await getTranslations("admin.pages.user");
  const options = parseAdminUserDetail(query);
  const now = new Date();
  const [detail, settings, feedback] = await Promise.all([
    getAdminUser(admin, id, options, now),
    getAppSettings(admin),
    countAdminUserFeedback(admin, id),
  ]);
  if (!detail) {
    notFound();
  }
  const { user } = detail;
  // The server refuses these too (`mutations.ts`); say why up front.
  let disabledReason: string | null = null;
  if (user.id === admin.user.id) {
    disabledReason = t("ownAccount");
  } else if (user.admin) {
    disabledReason = t("adminAccount");
  }
  return (
    <AdminPage
      title={user.name.trim() || user.email}
      crumbs={[{ label: t("crumb"), href: "/admin/users" }]}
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
      <div className="grid gap-3 sm:grid-cols-2">
        <AdminUserChatsLink userId={user.id} chats={detail.chats} />
        <AdminUserFeedbackLink
          userId={user.id}
          up={feedback.up}
          down={feedback.down}
        />
      </div>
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
                (user.admin ? t("adminCredits") : disabledReason)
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
                      <EmptyTitle>{t("activityEmptyTitle")}</EmptyTitle>
                      <EmptyDescription>
                        {t("activityEmptyDescription")}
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
