import { getTranslations } from "next-intl/server";
import { Suspense } from "react";
import { AdminAnnouncement } from "@/components/admin/admin-announcement";
import { AdminCreditSettings } from "@/components/admin/admin-credit-settings";
import { AdminEmailDomains } from "@/components/admin/admin-email-domains";
import { AdminPage, AdminSection } from "@/components/admin/admin-page";
import { AdminReferralTerms } from "@/components/admin/admin-referral-terms";
import { AdminLimits, AdminList } from "@/components/admin/admin-settings";
import { AdminSettingsSkeleton } from "@/components/admin/admin-skeletons";
import { AdminSwitches } from "@/components/admin/admin-switches";
import { getLiveAnnouncement } from "@/lib/admin/announcements";
import { listEmailDomainRules } from "@/lib/admin/email-domains";
import { parseAdminUserFilters } from "@/lib/admin/filters";
import { getAppSettings } from "@/lib/admin/settings";
import { listAdminUsers } from "@/lib/admin/users";
import { requireAdmin } from "@/lib/auth/session";
import { billingEnabled } from "@/lib/billing/config";

/**
 * The app switches and credits (`getAppSettings`), the email domain rules,
 * the announcement, the limits, the admins.
 */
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
  const t = await getTranslations("admin.pages.settings");
  const [settings, announcement, domainRules, admins] = await Promise.all([
    getAppSettings(admin),
    getLiveAnnouncement(admin),
    listEmailDomainRules(admin),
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
      title={t("title")}
      description={t("description")}
      className="max-w-3xl"
    >
      <AdminSection
        id="switches"
        title={t("switchesTitle")}
        description={t("switchesDescription")}
      >
        <AdminSwitches
          signupsEnabled={settings.signupsEnabled}
          chatEnabled={settings.chatEnabled}
          publicLinksEnabled={settings.publicLinksEnabled}
          referralsEnabled={
            billingEnabled() ? settings.referralsEnabled : undefined
          }
          updatedAt={settings.updatedAt}
          adminEmail={admin.user.email}
        />
      </AdminSection>
      <AdminSection id="email-domains" title={t("emailDomainsTitle")}>
        <AdminEmailDomains rules={domainRules} adminEmail={admin.user.email} />
      </AdminSection>
      <AdminSection id="announcement" title={t("announcementTitle")}>
        <AdminAnnouncement
          live={
            announcement && {
              messages: announcement.messages,
              linkUrl: announcement.linkUrl,
              tone: announcement.tone,
            }
          }
          adminEmail={admin.user.email}
        />
      </AdminSection>
      <AdminSection
        id="credits"
        title={t("creditsTitle")}
        description={t("creditsDescription")}
      >
        <AdminCreditSettings
          markupBps={settings.creditMarkupBps}
          markupBpsSetting={settings.creditMarkupBpsSetting}
          signupCreditMicros={settings.signupCreditMicros}
          signupCreditMicrosSetting={settings.signupCreditMicrosSetting}
          adminEmail={admin.user.email}
        />
      </AdminSection>
      {billingEnabled() ? (
        <AdminSection id="referrals" title={t("referralsTitle")}>
          <AdminReferralTerms
            terms={settings.referralTerms}
            setting={settings.referralTermsSetting}
            adminEmail={admin.user.email}
          />
        </AdminSection>
      ) : null}
      <AdminSection
        id="limits"
        title={t("limitsTitle")}
        description={t("limitsDescription")}
      >
        <AdminLimits />
      </AdminSection>
      <AdminSection
        id="admins"
        title={t("adminsTitle")}
        description={t("adminsDescription", { count: admins.total })}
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
