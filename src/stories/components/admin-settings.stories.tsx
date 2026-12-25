import {
  AdminAnnouncement,
  type AdminAnnouncementHandlers,
} from "@/components/admin/admin-announcement";
import { AdminCreditSettings } from "@/components/admin/admin-credit-settings";
import { AdminEmailDomains } from "@/components/admin/admin-email-domains";
import { AdminReferralTerms } from "@/components/admin/admin-referral-terms";
import { AdminLimits, AdminList } from "@/components/admin/admin-settings";
import {
  AdminSwitches,
  type AdminSwitchHandlers,
} from "@/components/admin/admin-switches";
import type { StoryFile } from "@/components/storyboard/types";
import type { ActionResult } from "@/lib/auth/action";
import { DEFAULT_REFERRAL_TERMS } from "@/lib/referrals/limits";
import {
  ADMIN_NOW,
  demoRows,
  fakeCreditSettingsHandlers,
  fakeEmailDomainsHandlers,
  fakeReferralTermsHandlers,
  worstRows,
} from "@/stories/admin-fixtures";

/** The first flip asks for the password (`admin`), like the real server. */
function fakeHandlers(): AdminSwitchHandlers {
  let confirmed = false;
  const flip = async (
    input: unknown,
  ): Promise<ActionResult<{ enabled: boolean }>> => {
    await new Promise((resolve) => setTimeout(resolve, 500));
    if (!confirmed) {
      return {
        ok: false,
        status: 403,
        error: "Confirm your password first.",
        code: "reauthenticate",
      };
    }
    return {
      ok: true,
      data: { enabled: (input as { enabled: boolean }).enabled },
    };
  };
  return {
    setSignupsEnabled: flip,
    setChatEnabled: flip,
    setPublicLinksEnabled: flip,
    setReferralsEnabled: flip,
    confirmPassword: async ({ password }) => {
      if (password !== "admin") {
        return {
          ok: false,
          status: 400,
          error: "That password is not correct.",
        };
      }
      confirmed = true;
      return { ok: true, data: null };
    },
  };
}

/** Like the server: the first change asks for the password (`admin`). */
function fakeAnnouncementHandlers(): AdminAnnouncementHandlers {
  const switches = fakeHandlers();
  const gate =
    <T,>(data: T) =>
    async (): Promise<ActionResult<T>> => {
      const result = await switches.setChatEnabled({ enabled: true });
      return result.ok ? { ok: true, data } : result;
    };
  return {
    publishAnnouncement: gate({ id: "story" }),
    endAnnouncement: gate({ ended: true }),
    confirmPassword: switches.confirmPassword,
  };
}

const liveAnnouncement = {
  messages: {
    en: "Scheduled maintenance tonight from 22:00 to 22:30 UTC.",
    bn: "আজ রাত ২২:০০ থেকে ২২:৩০ UTC পর্যন্ত রক্ষণাবেক্ষণ।",
  },
  linkUrl: "/settings",
  tone: "warning" as const,
};

function Frame({ children }: { children: React.ReactNode }) {
  return <div className="flex w-full max-w-3xl flex-col gap-3">{children}</div>;
}

const admins = [
  ...demoRows.filter((row) => row.admin),
  ...worstRows.slice(0, 2),
  demoRows[3],
].filter((row) => row !== undefined);

export const stories: StoryFile = {
  description:
    "The admin settings: the two app switches (each confirms with a plain statement of its effect, then asks for the password; type `admin`), the announcement (publish or end, same flow), the credit markup and sign-up credits (same flow), the limits the chat enforces (read-only), and who the admins are.",
  layout: "padded",
  stories: [
    {
      name: "Switches on",
      render: () => (
        <Frame>
          <AdminSwitches
            signupsEnabled
            chatEnabled
            publicLinksEnabled
            referralsEnabled
            updatedAt={null}
            handlers={fakeHandlers()}
          />
        </Frame>
      ),
    },
    {
      name: "Switches off",
      render: () => (
        <Frame>
          <AdminSwitches
            signupsEnabled={false}
            chatEnabled={false}
            publicLinksEnabled={false}
            referralsEnabled={false}
            updatedAt={ADMIN_NOW}
            handlers={fakeHandlers()}
          />
        </Frame>
      ),
    },
    {
      name: "Email domains, none",
      render: () => (
        <Frame>
          <AdminEmailDomains rules={[]} handlers={fakeEmailDomainsHandlers()} />
        </Frame>
      ),
    },
    {
      name: "Email domains",
      render: () => (
        <Frame>
          <AdminEmailDomains
            rules={[
              { domain: "burnermail.io", rule: "block" },
              { domain: "mail.example.org", rule: "allow" },
              {
                domain: `${"a-very-long-subdomain-label.".repeat(5)}example.com`,
                rule: "block",
              },
            ]}
            handlers={fakeEmailDomainsHandlers()}
          />
        </Frame>
      ),
    },
    {
      name: "Announcement, none",
      render: () => (
        <Frame>
          <AdminAnnouncement
            live={null}
            handlers={fakeAnnouncementHandlers()}
          />
        </Frame>
      ),
    },
    {
      name: "Announcement, live",
      render: () => (
        <Frame>
          <AdminAnnouncement
            live={liveAnnouncement}
            handlers={fakeAnnouncementHandlers()}
          />
        </Frame>
      ),
    },
    {
      name: "Announcement, new",
      render: () => (
        <Frame>
          <AdminAnnouncement
            live={liveAnnouncement}
            handlers={fakeAnnouncementHandlers()}
            defaultOpen
          />
        </Frame>
      ),
    },
    {
      name: "Credits, defaults",
      render: () => (
        <Frame>
          <AdminCreditSettings
            markupBps={7500}
            markupBpsSetting={null}
            signupCreditMicros={500_000_000}
            signupCreditMicrosSetting={null}
            handlers={fakeCreditSettingsHandlers()}
          />
        </Frame>
      ),
    },
    {
      name: "Credits, custom",
      render: () => (
        <Frame>
          <AdminCreditSettings
            markupBps={1250}
            markupBpsSetting={1250}
            signupCreditMicros={1_000_000_000}
            signupCreditMicrosSetting={1_000_000_000}
            handlers={fakeCreditSettingsHandlers()}
          />
        </Frame>
      ),
    },
    {
      name: "Credits, extremes",
      render: () => (
        <Frame>
          <AdminCreditSettings
            markupBps={100_000}
            markupBpsSetting={100_000}
            signupCreditMicros={100_000_000_000}
            signupCreditMicrosSetting={100_000_000_000}
            handlers={fakeCreditSettingsHandlers()}
          />
          <AdminCreditSettings
            markupBps={0}
            markupBpsSetting={0}
            signupCreditMicros={0}
            signupCreditMicrosSetting={0}
            handlers={fakeCreditSettingsHandlers()}
          />
        </Frame>
      ),
    },
    {
      name: "Referral rewards",
      render: () => (
        <Frame>
          <AdminReferralTerms
            terms={{ ...DEFAULT_REFERRAL_TERMS, holdDays: 14 }}
            setting={{
              referrerRewardMicros: null,
              inviteeRewardMicros: null,
              holdDays: 14,
              monthlyCap: null,
            }}
            handlers={fakeReferralTermsHandlers()}
          />
        </Frame>
      ),
    },
    {
      name: "Limits",
      render: () => (
        <Frame>
          <AdminLimits />
        </Frame>
      ),
    },
    {
      name: "Admins",
      render: () => (
        <Frame>
          <AdminList
            admins={admins}
            total={61}
            currentUserId={demoRows[1]?.id ?? ""}
          />
        </Frame>
      ),
    },
  ],
};
