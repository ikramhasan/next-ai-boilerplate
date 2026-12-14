import { Suspense } from "react";
import { AdminSettingsActions } from "@/app/(admin)/admin/admin-actions";
import { AdminData } from "@/app/(admin)/admin/admin-data";
import { getAppSettings } from "@/lib/admin/settings";
import { requireAdmin } from "@/lib/auth/session";

/* PLACEHOLDER markup: the app switches (`getAppSettings`). */
export default function AdminSettingsPage() {
  // Per request: the admin check and the data stream in behind <Suspense>
  // (nothing of the page is prerendered).
  return (
    <Suspense fallback={null}>
      <AdminSettingsPageContent />
    </Suspense>
  );
}

async function AdminSettingsPageContent() {
  const admin = await requireAdmin("/admin/settings");
  const settings = await getAppSettings(admin);
  return (
    <>
      <h1 className="font-semibold text-xl">Settings</h1>
      <AdminSettingsActions
        signupsEnabled={settings.signupsEnabled}
        chatEnabled={settings.chatEnabled}
      />
      <AdminData name="settings" data={settings} />
    </>
  );
}
