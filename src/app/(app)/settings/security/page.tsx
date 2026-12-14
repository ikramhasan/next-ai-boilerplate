import type { Metadata } from "next";
import { Suspense } from "react";
import { SettingsPageSkeleton } from "@/components/settings/settings-page-skeleton";
import { listUserPasskeys, listUserSessions } from "@/lib/auth/data";
import { getCurrentSession, requireUser } from "@/lib/auth/session";
import { SecurityForm } from "./security-form";

export const metadata: Metadata = { title: "Security" };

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
  return (
    <SecurityForm
      email={user.email}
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
