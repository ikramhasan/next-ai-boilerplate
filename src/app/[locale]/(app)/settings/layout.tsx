import { getTranslations } from "next-intl/server";
import { Suspense } from "react";
import {
  SettingsNavItem,
  SettingsShell,
} from "@/components/settings/settings-shell";
import { requireUser } from "@/lib/auth/session";
import { billingEnabled } from "@/lib/billing/config";
import { isDictationEnabled } from "@/lib/dictation/config";

/*
 * Settings inside the app shell (`../layout.tsx` has the sidebar and the
 * account menu). Each page reads the user inside its own <Suspense>; so
 * does the tab of an optional feature, which exists only where it is on.
 */
export default function SettingsLayout({
  children,
}: LayoutProps<"/[locale]/settings">) {
  return (
    <SettingsShell
      moreItems={
        <>
          <Suspense fallback={null}>
            <DictationTab />
          </Suspense>
          <Suspense fallback={null}>
            <BillingTab />
          </Suspense>
        </>
      }
    >
      {children}
    </SettingsShell>
  );
}

/** Read per request, after the session: never in the static shell. */
async function DictationTab() {
  await requireUser();
  if (!isDictationEnabled()) {
    return null;
  }
  const t = await getTranslations("settings.shell");
  return <SettingsNavItem href="/settings/dictation" label={t("dictation")} />;
}

/** Read per request, after the session: never in the static shell. */
async function BillingTab() {
  await requireUser();
  if (!billingEnabled()) {
    return null;
  }
  const t = await getTranslations("settings.shell");
  return <SettingsNavItem href="/settings/billing" label={t("billing")} />;
}
