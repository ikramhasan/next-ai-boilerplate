import { Suspense } from "react";
import { AdminCreditSettings } from "@/components/admin/admin-credit-settings";
import { AdminPage, AdminSection } from "@/components/admin/admin-page";
import { AdminLimits, AdminList } from "@/components/admin/admin-settings";
import { AdminSettingsSkeleton } from "@/components/admin/admin-skeletons";
import { AdminSwitches } from "@/components/admin/admin-switches";
import { parseAdminUserFilters } from "@/lib/admin/filters";
import { getAppSettings } from "@/lib/admin/settings";
import { listAdminUsers } from "@/lib/admin/users";
import { requireAdmin } from "@/lib/auth/session";

/** The app switches and credits (`getAppSettings`), the limits, the admins. */
export default function AdminSettingsPage() {
  // Per request: the admin check and the data stream in behind <Suspense>.
  return (
    <Suspense fallback={<AdminSettingsSkeleton />}>
      <AdminSettingsPageContent />
    </Suspense>
  );
}

async function AdminSettingsPageContent() {
  const admin = await requireAdmin("/admin/settings");
  const [settings, admins] = await Promise.all([
    getAppSettings(admin),
    listAdminUsers(
      admin,
      parseAdminUserFilters({
        role: "admin",
        sort: "name",
        dir: "asc",
        pageSize: "100",
      }),
    ),
  ]);
  return (
    <AdminPage
      title="Settings"
      description="Switches that change the app for everyone, what credits cost, the limits it enforces, and who can open this area."
      className="max-w-3xl"
    >
      <AdminSection
        id="switches"
        title="Switches"
        description="They take effect on the very next request."
      >
        <AdminSwitches
          signupsEnabled={settings.signupsEnabled}
          chatEnabled={settings.chatEnabled}
          updatedAt={settings.updatedAt}
          adminEmail={admin.user.email}
        />
      </AdminSection>
      <AdminSection
        id="credits"
        title="Credits"
        description="What people pay for model use, in credits (1 credit is $0.01). Every change is in the audit log."
      >
        <AdminCreditSettings
          markupBps={settings.creditMarkupBps}
          markupBpsSetting={settings.creditMarkupBpsSetting}
          signupCreditMicros={settings.signupCreditMicros}
          signupCreditMicrosSetting={settings.signupCreditMicrosSetting}
          adminEmail={admin.user.email}
        />
      </AdminSection>
      <AdminSection id="limits" title="Limits" description="Read-only here.">
        <AdminLimits />
      </AdminSection>
      <AdminSection
        id="admins"
        title="Admins"
        description={`${admins.total} ${admins.total === 1 ? "account has" : "accounts have"} admin access.`}
      >
        <AdminList
          admins={admins.rows}
          total={admins.total}
          currentUserId={admin.user.id}
        />
      </AdminSection>
    </AdminPage>
  );
}
