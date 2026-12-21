import type { Metadata } from "next";
import { getTranslations } from "next-intl/server";
import { Suspense } from "react";
import { SettingsPageSkeleton } from "@/components/settings/settings-page-skeleton";
import { userHasPassword } from "@/lib/auth/data";
import { requireUser } from "@/lib/auth/session";
import { ProfileForm } from "./profile-form";

export async function generateMetadata(): Promise<Metadata> {
  const t = await getTranslations("metadata");
  return { title: t("profile") };
}

export default function ProfilePage() {
  return (
    <Suspense fallback={<SettingsPageSkeleton sections={2} />}>
      <Profile />
    </Suspense>
  );
}

async function Profile() {
  const user = await requireUser("/settings");
  return (
    <ProfileForm
      user={{ name: user.name, email: user.email, image: user.image }}
      security={{
        hasPassword: await userHasPassword(user.id),
        twoFactorEnabled: user.twoFactorEnabled,
      }}
    />
  );
}
