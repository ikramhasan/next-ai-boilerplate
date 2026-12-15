import type { Metadata } from "next";
import { getTranslations } from "next-intl/server";
import { Suspense } from "react";
import { SettingsPageSkeleton } from "@/components/settings/settings-page-skeleton";
import { requireUser } from "@/lib/auth/session";
import { getMemoryOverview } from "@/lib/memory/store";
import { MemoryForm } from "./memory-form";

export async function generateMetadata(): Promise<Metadata> {
  const t = await getTranslations("settings.memory");
  return { title: t("title") };
}

/**
 * The user's saved memories: one card with the switch and the entries. Memory is the user's own content: read per request for
 * the session's user, never cached.
 */
export default function MemoryPage() {
  return (
    <Suspense fallback={<SettingsPageSkeleton sections={1} />}>
      <Memory />
    </Suspense>
  );
}

async function Memory() {
  const user = await requireUser("/settings/memory");
  const overview = await getMemoryOverview(user.id);
  return (
    <MemoryForm
      enabled={overview.enabled}
      entries={overview.entries.map(({ ref, content }) => ({ ref, content }))}
    />
  );
}
