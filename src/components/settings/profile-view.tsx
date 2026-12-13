"use client";

import { type FormEvent, useState } from "react";
import { AvatarPicker, precheckPhoto } from "@/components/auth/avatar-picker";
import { FormMessage, type SubmitResult } from "@/components/auth/form-parts";
import { PasswordDialog } from "@/components/settings/password-dialog";
import { SettingsSection } from "@/components/settings/settings-section";
import { Button } from "@/components/ui/button";
import {
  Field,
  FieldDescription,
  FieldError,
  FieldLabel,
} from "@/components/ui/field";
import { Input } from "@/components/ui/input";
import { Spinner } from "@/components/ui/spinner";

export type ProfileViewProps = {
  user: { name: string; email: string; image: string | null };
  onUploadPhoto: (file: File) => Promise<SubmitResult>;
  onRemovePhoto: () => Promise<SubmitResult>;
  onSaveName: (name: string) => Promise<SubmitResult>;
  onDeleteAccount: (password: string) => Promise<SubmitResult>;
};

export function ProfileView({
  user,
  onUploadPhoto,
  onRemovePhoto,
  onSaveName,
  onDeleteAccount,
}: ProfileViewProps) {
  const [name, setName] = useState(user.name);
  const [savingName, setSavingName] = useState(false);
  const [nameStatus, setNameStatus] = useState<{
    tone: "error" | "success";
    text: string;
  } | null>(null);
  const [photoPending, setPhotoPending] = useState(false);
  const [photoError, setPhotoError] = useState<string | null>(null);
  const [deleteOpen, setDeleteOpen] = useState(false);

  async function photoAction(action: () => Promise<SubmitResult>) {
    setPhotoPending(true);
    setPhotoError(null);
    try {
      const result = await action();
      if (!result.ok) {
        setPhotoError(result.error);
      }
    } catch {
      setPhotoError("Something went wrong. Try again.");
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
          ? { tone: "success", text: "Name saved." }
          : { tone: "error", text: result.error },
      );
    } catch {
      setNameStatus({
        tone: "error",
        text: "Something went wrong. Try again.",
      });
    } finally {
      setSavingName(false);
    }
  }

  const nameChanged = name.trim() !== user.name && name.trim().length > 0;

  return (
    <>
      <SettingsSection
        id="profile"
        title="Profile"
        description="How you appear in the app."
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
            <FieldLabel htmlFor="profile-name">Name</FieldLabel>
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
                Save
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
          <FieldLabel htmlFor="profile-email">Email</FieldLabel>
          <Input
            id="profile-email"
            value={user.email}
            readOnly
            variant="secondary"
            className="text-muted-foreground"
          />
          <FieldDescription>
            Your sign-in address. It cannot be changed here.
          </FieldDescription>
        </Field>
      </SettingsSection>

      <SettingsSection
        id="delete-account"
        tone="danger"
        title="Delete account"
        description="Permanently delete your account, your photo and everything stored with it. This cannot be undone."
        action={
          <Button
            variant="destructive-soft"
            size="sm"
            onClick={() => setDeleteOpen(true)}
          >
            Delete account
          </Button>
        }
      />

      <PasswordDialog
        open={deleteOpen}
        onOpenChange={setDeleteOpen}
        title="Delete your account?"
        description="Enter your password to confirm. You will be signed out everywhere and your data will be removed."
        confirmLabel="Delete account"
        destructive
        email={user.email}
        onSubmit={onDeleteAccount}
      />
    </>
  );
}
