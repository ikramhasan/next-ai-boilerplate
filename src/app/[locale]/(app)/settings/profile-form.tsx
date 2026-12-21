"use client";

import { useRouter } from "next/navigation";
import { useTranslations } from "next-intl";
import { useChatApp } from "@/components/chat/chat-app-provider";
import { ProfileView } from "@/components/settings/profile-view";
import { removeAvatar } from "@/lib/auth/actions";
import { authClient } from "@/lib/auth/client";
import {
  cancelEmailChangeAction,
  resendEmailChangeCodeAction,
  startEmailChangeAction,
  verifyEmailChangeCodeAction,
} from "@/lib/auth/email-change-actions";
import { describeAuthError } from "@/lib/auth/errors";

export function ProfileForm({
  user,
  security,
}: {
  user: { name: string; email: string; image: string | null };
  security: { hasPassword: boolean; twoFactorEnabled: boolean };
}) {
  const t = useTranslations("settings.profile");
  const tAuth = useTranslations("auth.errors");
  const router = useRouter();
  const { sync } = useChatApp();

  return (
    <ProfileView
      user={user}
      security={security}
      emailChange={{
        onStart: (input) => startEmailChangeAction(input),
        onVerify: (code) => verifyEmailChangeCodeAction({ code }),
        onResend: () => resendEmailChangeCodeAction({}),
        onCancel: () => void cancelEmailChangeAction({}),
        // Server-rendered pages show the old address until refreshed.
        onChanged: () => router.refresh(),
      }}
      onUploadPhoto={async (file) => {
        const form = new FormData();
        form.set("photo", file);
        const response = await fetch("/api/avatar", {
          method: "POST",
          body: form,
        });
        if (!response.ok) {
          const body = (await response.json().catch(() => null)) as {
            message?: string;
          } | null;
          return {
            ok: false,
            error: body?.message ?? t("photoFailed"),
          };
        }
        router.refresh();
        return { ok: true };
      }}
      onRemovePhoto={async () => {
        const result = await removeAvatar({});
        if (!result.ok) {
          return result;
        }
        router.refresh();
        return { ok: true };
      }}
      onSaveName={async (name) => {
        const { error } = await authClient.updateUser({ name });
        if (error) {
          return { ok: false, ...describeAuthError(error, tAuth) };
        }
        router.refresh();
        return { ok: true };
      }}
      onDeleteAccount={async (password) => {
        const { error } = await authClient.deleteUser({ password });
        if (error) {
          return { ok: false, ...describeAuthError(error, tAuth) };
        }
        // Nothing of the account stays on the device.
        await sync.wipe();
        window.location.assign("/sign-up");
        return { ok: true };
      }}
    />
  );
}
