"use client";

import { useTranslations } from "next-intl";
import { type FormEvent, useState } from "react";
import {
  AvatarPicker,
  usePrecheckPhoto,
} from "@/components/auth/avatar-picker";
import { FormMessage, type SubmitResult } from "@/components/auth/form-parts";
import { LanguageSelect } from "@/components/language-menu";
import {
  EmailChangeDialog,
  type EmailChangeHandlers,
} from "@/components/settings/email-change-dialog";
import { PasswordDialog } from "@/components/settings/password-dialog";
import { SettingsSection } from "@/components/settings/settings-section";
import { Button } from "@/components/ui/button";
import { Field, FieldError, FieldLabel } from "@/components/ui/field";
import { Input } from "@/components/ui/input";
import { Spinner } from "@/components/ui/spinner";

export type ProfileViewProps = {
  user: { name: string; email: string; image: string | null };
  /** What the email change asks for besides the codes. */
  security: { hasPassword: boolean; twoFactorEnabled: boolean };
  emailChange: EmailChangeHandlers;
  onUploadPhoto: (file: File) => Promise<SubmitResult>;
  onRemovePhoto: () => Promise<SubmitResult>;
  onSaveName: (name: string) => Promise<SubmitResult>;
  onDeleteAccount: (password: string) => Promise<SubmitResult>;
};

export function ProfileView({
  user,
  security,
  emailChange,
  onUploadPhoto,
  onRemovePhoto,
  onSaveName,
  onDeleteAccount,
}: ProfileViewProps) {
  const t = useTranslations("settings.profile");
  const tDelete = useTranslations("settings.deleteAccount");
  const tLanguage = useTranslations("common.language");
  const tActions = useTranslations("common.actions");
  const tErrors = useTranslations("errors");
  const precheckPhoto = usePrecheckPhoto();
  const [name, setName] = useState(user.name);
  const [savingName, setSavingName] = useState(false);
  const [nameStatus, setNameStatus] = useState<{
    tone: "error" | "success";
    text: string;
  } | null>(null);
  const [photoPending, setPhotoPending] = useState(false);
  const [photoError, setPhotoError] = useState<string | null>(null);
  const [deleteOpen, setDeleteOpen] = useState(false);
  const [emailOpen, setEmailOpen] = useState(false);

  async function photoAction(action: () => Promise<SubmitResult>) {
    setPhotoPending(true);
    setPhotoError(null);
    try {
      const result = await action();
      if (!result.ok) {
        setPhotoError(result.error);
      }
    } catch {
      setPhotoError(tErrors("generic"));
    } finally {
      setPhotoPending(false);
    }
  }

  async function saveName(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setSavingName(true);
    setNameStatus(null);
    try {
      const result = await onSaveName(name.trim());
      setNameStatus(
        result.ok
          ? { tone: "success", text: t("nameSaved") }
          : { tone: "error", text: result.error },
      );
    } catch {
      setNameStatus({ tone: "error", text: tErrors("generic") });
    } finally {
      setSavingName(false);
    }
  }

  const nameChanged = name.trim() !== user.name && name.trim().length > 0;

  return (
    <>
      <SettingsSection
        id="profile"
        title={t("title")}
        description={t("description")}
      >
        <Field data-invalid={photoError ? true : undefined}>
          <AvatarPicker
            imageUrl={user.image}
            name={user.name}
            pending={photoPending}
            invalid={Boolean(photoError)}
            onSelect={(file) => {
              const problem = precheckPhoto(file);
              if (problem) {
                setPhotoError(problem);
                return;
              }
              void photoAction(() => onUploadPhoto(file));
            }}
            onRemove={() => void photoAction(onRemovePhoto)}
          />
          {photoError ? <FieldError>{photoError}</FieldError> : null}
        </Field>

        <form className="flex flex-col gap-4" onSubmit={saveName} noValidate>
          <Field data-invalid={nameStatus?.tone === "error" ? true : undefined}>
            <FieldLabel htmlFor="profile-name">{t("name")}</FieldLabel>
            <div className="flex flex-col gap-2 sm:flex-row">
              <Input
                id="profile-name"
                name="name"
                autoComplete="name"
                maxLength={100}
                value={name}
                onChange={(event) => {
                  setName(event.target.value);
                  setNameStatus(null);
                }}
                aria-invalid={nameStatus?.tone === "error" ? true : undefined}
              />
              <Button
                type="submit"
                variant="secondary"
                disabled={!nameChanged || savingName}
                className="sm:w-24"
              >
                {savingName ? <Spinner /> : null}
                {tActions("save")}
              </Button>
            </div>
            {nameStatus?.tone === "error" ? (
              <FieldError>{nameStatus.text}</FieldError>
            ) : null}
          </Field>
          {nameStatus?.tone === "success" ? (
            <FormMessage tone="success">{nameStatus.text}</FormMessage>
          ) : null}
        </form>

        <Field>
          <FieldLabel htmlFor="profile-email">{t("email")}</FieldLabel>
          <div className="flex flex-col gap-2 sm:flex-row">
            <Input
              id="profile-email"
              value={user.email}
              readOnly
              variant="secondary"
              className="text-muted-foreground"
            />
            <Button
              type="button"
              variant="secondary"
              className="sm:w-24"
              aria-haspopup="dialog"
              onClick={() => setEmailOpen(true)}
            >
              {t("changeEmail")}
            </Button>
          </div>
        </Field>
      </SettingsSection>

      <SettingsSection
        id="language"
        title={tLanguage("label")}
        description={tLanguage("description")}
      >
        <LanguageSelect id="profile-language" />
      </SettingsSection>

      <SettingsSection
        id="delete-account"
        tone="danger"
        title={tDelete("title")}
        description={tDelete("description")}
        action={
          <Button
            variant="destructive-soft"
            size="sm"
            onClick={() => setDeleteOpen(true)}
          >
            {tDelete("button")}
          </Button>
        }
      />

      <EmailChangeDialog
        open={emailOpen}
        onOpenChange={setEmailOpen}
        email={user.email}
        hasPassword={security.hasPassword}
        twoFactorEnabled={security.twoFactorEnabled}
        handlers={emailChange}
      />

      <PasswordDialog
        open={deleteOpen}
        onOpenChange={setDeleteOpen}
        title={tDelete("dialogTitle")}
        description={tDelete("dialogDescription")}
        confirmLabel={tDelete("confirm")}
        destructive
        email={user.email}
        onSubmit={onDeleteAccount}
      />
    </>
  );
}
