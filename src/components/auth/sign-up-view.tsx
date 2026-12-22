"use client";

import { useTranslations } from "next-intl";
import {
  type FormEvent,
  type ReactNode,
  useEffect,
  useRef,
  useState,
} from "react";
import { AuthCard, AuthLink } from "@/components/auth/auth-card";
import {
  AvatarPicker,
  usePrecheckPhoto,
} from "@/components/auth/avatar-picker";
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
import { useEarlyInput } from "@/hooks/use-early-input";
import type { AppHref } from "@/i18n/navigation";
import { PASSWORD_RULES } from "@/lib/auth/config";

type SignUpValues = {
  name: string;
  email: string;
  password: string;
  photo: File | null;
  /** An invite code, when one was typed. */
  code: string;
};

export type SignUpViewProps = {
  captcha: ReactNode;
  defaultValues?: Partial<Omit<SignUpValues, "photo" | "code">>;
  /** Preview shown before any file is picked (stories). */
  defaultPhotoUrl?: string | null;
  defaultError?: { message: string; field?: string };
  /** Shown above the form on arrival (e.g. arriving from a shared link). */
  notice?: string;
  /** The "Sign in" link (carries the return path). */
  signInHref?: AppHref;
  /** An invitation's address: shown, not editable. */
  emailLocked?: boolean;
  /** Whose invite link brought them. */
  referrerName?: string;
  /** Offer a field for an invite code. */
  askForCode?: boolean;
  onSubmit: (values: SignUpValues) => Promise<SubmitResult>;
};

export function SignUpView({
  captcha,
  defaultValues,
  defaultPhotoUrl = null,
  defaultError,
  notice,
  signInHref = "/sign-in",
  emailLocked = false,
  referrerName,
  askForCode = false,
  onSubmit,
}: SignUpViewProps) {
  const t = useTranslations("auth.signUp");
  const tCommon = useTranslations("auth.common");
  const precheckPhoto = usePrecheckPhoto();
  const [name, setName] = useState(defaultValues?.name ?? "");
  const [email, setEmail] = useState(defaultValues?.email ?? "");
  const [password, setPassword] = useState(defaultValues?.password ?? "");
  // What was typed (or autofilled) before hydration counts.
  const nameInput = useRef<HTMLInputElement>(null);
  const emailInput = useRef<HTMLInputElement>(null);
  const passwordInput = useRef<HTMLInputElement>(null);
  useEarlyInput(nameInput, name, setName);
  useEarlyInput(emailInput, email, setEmail);
  useEarlyInput(passwordInput, password, setPassword);
  const [code, setCode] = useState("");
  const [codeShown, setCodeShown] = useState(defaultError?.field === "code");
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
      const result = await onSubmit({
        name,
        email,
        password,
        photo,
        code: code.trim(),
      });
      if (!result.ok) {
        setError({ message: result.error, field: result.field });
        setPending(false);
      }
    } catch {
      setError({ message: tCommon("genericError") });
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
      title={t("title")}
      description={t("description")}
      footer={t.rich("footer", {
        link: (chunks) => <AuthLink href={signInHref}>{chunks}</AuthLink>,
      })}
    >
      {notice ? <FormMessage tone="info">{notice}</FormMessage> : null}
      <InvitedBy name={referrerName} />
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
          <FieldLabel htmlFor="sign-up-name">{t("name")}</FieldLabel>
          <Input
            ref={nameInput}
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
          <FieldLabel htmlFor="sign-up-email">{tCommon("email")}</FieldLabel>
          <Input
            ref={emailInput}
            id="sign-up-email"
            name="email"
            type="email"
            inputMode="email"
            autoComplete="email"
            autoCapitalize="none"
            spellCheck={false}
            required
            maxLength={254}
            readOnly={emailLocked}
            value={email}
            onChange={(event) => setEmail(event.target.value)}
            aria-invalid={invalid("email")}
          />
          {fieldError("email")}
        </Field>
        <Field data-invalid={invalid("password")}>
          <FieldLabel htmlFor="sign-up-password">
            {tCommon("password")}
          </FieldLabel>
          <PasswordInput
            ref={passwordInput}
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
              {t("passwordHint", { min: PASSWORD_RULES.min })}
            </FieldDescription>
          )}
        </Field>
        {askForCode && codeShown ? (
          <Field data-invalid={invalid("code")}>
            <FieldLabel htmlFor="sign-up-code">{t("code")}</FieldLabel>
            <Input
              id="sign-up-code"
              name="code"
              autoComplete="off"
              autoCapitalize="characters"
              spellCheck={false}
              autoFocus
              maxLength={20}
              value={code}
              onChange={(event) => setCode(event.target.value)}
              aria-invalid={invalid("code")}
            />
            {fieldError("code")}
          </Field>
        ) : null}
        {askForCode && !codeShown ? (
          <Button
            type="button"
            variant="ghost"
            size="sm"
            // Its text lines up with the labels above.
            className="-ms-3 self-start"
            onClick={() => setCodeShown(true)}
          >
            {t("haveCode")}
          </Button>
        ) : null}
        {captcha}
        {fieldError("captcha")}
        <Button type="submit" className="w-full" disabled={pending}>
          {pending ? <Spinner /> : null}
          {t("submit")}
        </Button>
      </form>
    </AuthCard>
  );
}

/** Whose invite link brought them; nothing without one. */
function InvitedBy({ name }: { name: string | undefined }) {
  const t = useTranslations("auth");
  return name === undefined ? null : (
    <FormMessage tone="info">
      {t("signUp.notices.referrer", { name: name || t("referral.friend") })}
    </FormMessage>
  );
}
