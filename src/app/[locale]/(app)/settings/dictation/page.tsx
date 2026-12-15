import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { getTranslations } from "next-intl/server";
import { Suspense } from "react";
import { DictationSection } from "@/components/settings/dictation-section";
import { SettingsPageSkeleton } from "@/components/settings/settings-page-skeleton";
import { requireUser } from "@/lib/auth/session";
import { isDictationEnabled } from "@/lib/dictation/config";

export async function generateMetadata(): Promise<Metadata> {
  const t = await getTranslations("settings.dictation");
  return { title: t("pageTitle") };
}

/**
 * The microphone dictation listens to. Only where dictation is on
 * (decided per request, after the session); otherwise the ordinary 404,
 * as the proxy answers too. The choice lives in the browser, so the
 * server renders no data here.
 */
export default function DictationSettingsPage() {
  return (
    <Suspense fallback={<SettingsPageSkeleton sections={1} />}>
      <DictationSettings />
    </Suspense>
  );
}

async function DictationSettings() {
  await requireUser("/settings/dictation");
  if (!isDictationEnabled()) {
    notFound();
  }
  return <DictationSection />;
}
