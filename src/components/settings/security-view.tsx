"use client";

import { useTranslations } from "next-intl";
import { useRef, useState } from "react";
import type { SubmitResult } from "@/components/auth/form-parts";
import {
  type PasskeyItem,
  PasskeysSection,
} from "@/components/settings/passkeys-section";
import { PasswordDialog } from "@/components/settings/password-dialog";
import {
  PasswordSection,
  type PasswordSectionProps,
} from "@/components/settings/password-section";
import {
  type SessionItem,
  SessionsSection,
} from "@/components/settings/sessions-section";
import {
  TwoFactorSection,
  type TwoFactorSectionProps,
} from "@/components/settings/two-factor-section";

export type SecurityViewProps = {
  email: string;
  twoFactorEnabled: boolean;
  passkeys: PasskeyItem[];
  sessions: SessionItem[];
  onChangePassword: PasswordSectionProps["onChangePassword"];
  twoFactor: Omit<TwoFactorSectionProps, "enabled" | "email">;
  onAddPasskey: () => Promise<SubmitResult>;
  onDeletePasskey: (id: string) => Promise<SubmitResult>;
  onConfirmPassword: (password: string) => Promise<SubmitResult>;
  onRevokeSession: (id: string) => Promise<SubmitResult>;
  onRevokeOtherSessions: () => Promise<SubmitResult>;
};

export function SecurityView({
  email,
  twoFactorEnabled,
  passkeys,
  sessions,
  onChangePassword,
  twoFactor,
  onAddPasskey,
  onDeletePasskey,
  onConfirmPassword,
  onRevokeSession,
  onRevokeOtherSessions,
}: SecurityViewProps) {
  const t = useTranslations("settings.reauth");
  const tActions = useTranslations("common.actions");
  const [reauthOpen, setReauthOpen] = useState(false);
  const resolveReauth = useRef<((confirmed: boolean) => void) | null>(null);

  function requestReauth(): Promise<boolean> {
    setReauthOpen(true);
    return new Promise((resolve) => {
      resolveReauth.current = resolve;
    });
  }

  function settleReauth(confirmed: boolean) {
    resolveReauth.current?.(confirmed);
    resolveReauth.current = null;
  }

  return (
    <>
      <PasswordSection email={email} onChangePassword={onChangePassword} />
      <TwoFactorSection
        enabled={twoFactorEnabled}
        email={email}
        {...twoFactor}
      />
      <PasskeysSection
        passkeys={passkeys}
        onAdd={onAddPasskey}
        onDelete={onDeletePasskey}
        requestReauth={requestReauth}
      />
      <SessionsSection
        sessions={sessions}
        onRevoke={onRevokeSession}
        onRevokeOthers={onRevokeOtherSessions}
      />
      <PasswordDialog
        open={reauthOpen}
        onOpenChange={(open) => {
          setReauthOpen(open);
          if (!open) {
            settleReauth(false);
          }
        }}
        email={email}
        title={t("title")}
        description={t("description")}
        confirmLabel={tActions("confirm")}
        onSubmit={async (password) => {
          const result = await onConfirmPassword(password);
          if (result.ok) {
            settleReauth(true);
          }
          return result;
        }}
      />
    </>
  );
}
