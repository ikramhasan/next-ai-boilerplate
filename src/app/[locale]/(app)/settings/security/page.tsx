import type { Metadata } from "next";
import { getTranslations } from "next-intl/server";
import { Suspense } from "react";
import { SettingsPageSkeleton } from "@/components/settings/settings-page-skeleton";
import { listUserPasskeys, listUserSessions } from "@/lib/auth/data";
import { getCurrentSession, requireUser } from "@/lib/auth/session";
import { SecurityForm } from "./security-form";

export async function generateMetadata(): Promise<Metadata> {
  const t = await getTranslations("metadata");
  return { title: t("security") };
}

export default function SecurityPage() {
  return (
    <Suspense fallback={<SettingsPageSkeleton sections={4} />}>
      <Security />
    </Suspense>
  );
}

async function Security() {
  const user = await requireUser("/settings/security");
  const current = await getCurrentSession();
  const [passkeys, sessions] = await Promise.all([
    listUserPasskeys(user.id),
    listUserSessions(user.id, current?.session.id ?? ""),
  ]);
  // Admin text reaches admins only: the passkey rule's refusal
  // (`security-plugin.ts`) in words, for accounts it applies to.
  const adminPasskeyRule =
    user.isAdmin || user.adminNeedsTwoFactor
      ? (await getTranslations("admin"))("passkeyRule")
      : undefined;
  return (
    <SecurityForm
      email={user.email}
      adminPasskeyRule={adminPasskeyRule}
      twoFactorEnabled={user.twoFactorEnabled}
      passkeys={passkeys.map(({ id, name, createdAt, deviceType }) => ({
        id,
        name,
        createdAt,
        deviceType,
      }))}
      sessions={sessions.map(
        ({ id, userAgent, ipAddress, lastActiveAt, current: isCurrent }) => ({
          id,
          userAgent,
          ipAddress,
          lastActiveAt,
          current: isCurrent,
        }),
      )}
    />
  );
}
