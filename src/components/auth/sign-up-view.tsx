"use client";

import { type FormEvent, type ReactNode, useEffect, useState } from "react";
import { AuthCard, AuthLink } from "@/components/auth/auth-card";
import { AvatarPicker, precheckPhoto } from "@/components/auth/avatar-picker";
import {
  FormMessage,
  PasswordInput,
  type SubmitResult,
} from "@/components/auth/form-parts";
import { Button } from "@/components/ui/button";
import {
  Field,
  FieldDescription,
  FieldError,
  FieldLabel,
} from "@/components/ui/field";
import { Input } from "@/components/ui/input";
import { Spinner } from "@/components/ui/spinner";
import { PASSWORD_RULES } from "@/lib/auth/config";

type SignUpValues = {
  name: string;
  email: string;
  password: string;
  photo: File | null;
};

export type SignUpViewProps = {
  captcha: ReactNode;
  defaultValues?: Partial<Omit<SignUpValues, "photo">>;
  /** Preview shown before any file is picked (stories). */
  defaultPhotoUrl?: string | null;
  defaultError?: { message: string; field?: string };
  onSubmit: (values: SignUpValues) => Promise<SubmitResult>;
};

export function SignUpView({
  captcha,
  defaultValues,
  defaultPhotoUrl = null,
  defaultError,
  onSubmit,
}: SignUpViewProps) {
  const [name, setName] = useState(defaultValues?.name ?? "");
  const [email, setEmail] = useState(defaultValues?.email ?? "");
  const [password, setPassword] = useState(defaultValues?.password ?? "");
  const [photo, setPhoto] = useState<File | null>(null);
  const [previewUrl, setPreviewUrl] = useState<string | null>(defaultPhotoUrl);
  const [pending, setPending] = useState(false);
  const [error, setError] = useState(defaultError ?? null);

  // Release the blob URL when the preview changes or the form goes away.
  useEffect(() => {
    return () => {
      if (previewUrl?.startsWith("blob:")) {
        URL.revokeObjectURL(previewUrl);
      }
    };
  }, [previewUrl]);

  function pickPhoto(file: File) {
    const problem = precheckPhoto(file);
    if (problem) {
      setError({ message: problem, field: "photo" });
      return;
    }
    setError((current) => (current?.field === "photo" ? null : current));
    setPhoto(file);
    setPreviewUrl(URL.createObjectURL(file));
  }

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setPending(true);
    setError(null);
    try {
      const result = await onSubmit({ name, email, password, photo });
      if (!result.ok) {
        setError({ message: result.error, field: result.field });
        setPending(false);
      }
    } catch {
      setError({ message: "Something went wrong. Try again." });
      setPending(false);
    }
  }

  const fieldError = (field: string) =>
    error?.field === field ? (
      <FieldError id={`sign-up-${field}-error`}>{error.message}</FieldError>
    ) : null;
  const invalid = (field: string) => error?.field === field || undefined;

  return (
    <AuthCard
      title="Create your account"
      description="It takes a minute. We will email you a link to confirm your address."
      footer={
        <>
          Already have an account? <AuthLink href="/sign-in">Sign in</AuthLink>
        </>
      }
    >
      {error && !error.field ? (
        <FormMessage>{error.message}</FormMessage>
      ) : null}
      <form className="flex flex-col gap-4" onSubmit={submit} noValidate>
        <Field data-invalid={invalid("photo")}>
          <AvatarPicker
            imageUrl={previewUrl}
            name={name}
            optional
            invalid={Boolean(invalid("photo"))}
            describedBy={invalid("photo") ? "sign-up-photo-error" : undefined}
            onSelect={pickPhoto}
            onRemove={() => {
              setPhoto(null);
              setPreviewUrl(null);
            }}
            pending={false}
          />
          {fieldError("photo")}
        </Field>
        <Field data-invalid={invalid("name")}>
          <FieldLabel htmlFor="sign-up-name">Name</FieldLabel>
          <Input
            id="sign-up-name"
            name="name"
            autoComplete="name"
            required
            maxLength={100}
            value={name}
            onChange={(event) => setName(event.target.value)}
            aria-invalid={invalid("name")}
          />
          {fieldError("name")}
        </Field>
        <Field data-invalid={invalid("email")}>
          <FieldLabel htmlFor="sign-up-email">Email</FieldLabel>
          <Input
            id="sign-up-email"
            name="email"
            type="email"
            inputMode="email"
            autoComplete="email"
            autoCapitalize="none"
            spellCheck={false}
            required
            maxLength={254}
            value={email}
            onChange={(event) => setEmail(event.target.value)}
            aria-invalid={invalid("email")}
          />
          {fieldError("email")}
        </Field>
        <Field data-invalid={invalid("password")}>
          <FieldLabel htmlFor="sign-up-password">Password</FieldLabel>
          <PasswordInput
            id="sign-up-password"
            name="password"
            autoComplete="new-password"
            required
            minLength={PASSWORD_RULES.min}
            maxLength={PASSWORD_RULES.max}
            value={password}
            onChange={(event) => setPassword(event.target.value)}
            aria-invalid={invalid("password")}
            aria-describedby="sign-up-password-hint"
          />
          {fieldError("password") ?? (
            <FieldDescription id="sign-up-password-hint">
              At least {PASSWORD_RULES.min} characters. A short phrase works
              well.
            </FieldDescription>
          )}
        </Field>
        {captcha}
        {fieldError("captcha")}
        <Button type="submit" className="w-full" disabled={pending}>
          {pending ? <Spinner /> : null}
          Create account
        </Button>
      </form>
    </AuthCard>
  );
}
