import type { Metadata } from "next";
import { Suspense } from "react";
import { SettingsPageSkeleton } from "@/components/settings/settings-page-skeleton";
import { requireUser } from "@/lib/auth/session";
import { ProfileForm } from "./profile-form";

export const metadata: Metadata = { title: "Profile" };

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
    />
  );
}
