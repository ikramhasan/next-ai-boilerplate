"use client";

import { useTranslations } from "next-intl";
import { type FormEvent, useState } from "react";
import { Button } from "@/components/ui/button";
import { Field, FieldError, FieldLabel } from "@/components/ui/field";
import { Input } from "@/components/ui/input";
import { Spinner } from "@/components/ui/spinner";

export type FormOutcome = { ok: true } | { ok: false; error: string };

/** One field and its button; it empties once the server agreed. */
export function InlineForm({
  id,
  type,
  label,
  placeholder,
  submitLabel,
  autoFocus,
  secret = false,
  onSubmit,
}: {
  id: string;
  type: "email" | "text";
  label: string;
  placeholder?: string;
  submitLabel: string;
  autoFocus?: boolean;
  /** Worth something to whoever reads it: left out of session recordings. */
  secret?: boolean;
  onSubmit: (value: string) => Promise<FormOutcome>;
}) {
  const generic = useTranslations("errors")("generic");
  const [value, setValue] = useState("");
  const [pending, setPending] = useState(false);
  const [error, setError] = useState<string | null>(null);
  async function submit(event: FormEvent) {
    event.preventDefault();
    setPending(true);
    setError(null);
    const result = await onSubmit(value.trim()).catch(() => ({
      ok: false as const,
      error: generic,
    }));
    setPending(false);
    if (result.ok) {
      setValue("");
    } else {
      setError(result.error);
    }
  }
  return (
    <form onSubmit={submit} noValidate>
      <Field data-invalid={error ? true : undefined}>
        <FieldLabel htmlFor={id}>{label}</FieldLabel>
        <div className="flex items-center gap-2">
          <Input
            id={id}
            type={type}
            inputMode={type}
            autoComplete="off"
            autoCapitalize="none"
            spellCheck={false}
            autoFocus={autoFocus}
            maxLength={254}
            placeholder={placeholder}
            value={value}
            data-replay={secret ? "hide" : undefined}
            aria-invalid={error ? true : undefined}
            onChange={(event) => {
              setValue(event.target.value);
              setError(null);
            }}
            className="min-w-0 flex-1"
          />
          <Button type="submit" disabled={pending || value.trim() === ""}>
            {pending ? <Spinner /> : null}
            {submitLabel}
          </Button>
        </div>
        {error ? <FieldError>{error}</FieldError> : null}
      </Field>
    </form>
  );
}
