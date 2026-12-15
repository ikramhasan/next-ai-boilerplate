import type { Metadata } from "next";
import { getTranslations } from "next-intl/server";
import { Suspense } from "react";
import { SettingsPageSkeleton } from "@/components/settings/settings-page-skeleton";
import { requireUser } from "@/lib/auth/session";
import { getToolPermissionMode } from "@/lib/connections/permission";
import { PermissionsForm } from "./permissions-form";

export async function generateMetadata(): Promise<Metadata> {
  const t = await getTranslations("settings.permissions");
  return { title: t("pageTitle") };
}

/**
 * Whether the assistant asks before acting. Exists whether or not
 * connections are configured: it also governs the app's own approval
 * tools.
 */
export default function PermissionsPage() {
  return (
    <Suspense fallback={<SettingsPageSkeleton sections={1} />}>
      <Permissions />
    </Suspense>
  );
}

async function Permissions() {
  const user = await requireUser("/settings/permissions");
  const mode = await getToolPermissionMode(user.id);
  return <PermissionsForm initial={{ mode }} />;
}
