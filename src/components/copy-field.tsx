"use client";

import { CheckIcon, CopyIcon } from "lucide-react";
import { useTranslations } from "next-intl";
import { useEffect, useState } from "react";
import { Button } from "@/components/ui/button";
import { Field, FieldLabel } from "@/components/ui/field";
import { Input } from "@/components/ui/input";

/** A value to take along (a link, a code): read-only, with a copy button. */
export function CopyField({
  id,
  label,
  copyLabel,
  value,
  shown,
  className,
}: {
  id: string;
  label: string;
  copyLabel: string;
  value: string;
  shown: string;
  className?: string;
}) {
  const t = useTranslations("common.actions");
  const [copied, setCopied] = useState(false);
  useEffect(() => {
    if (!copied) {
      return;
    }
    const timer = setTimeout(() => setCopied(false), 2000);
    return () => clearTimeout(timer);
  }, [copied]);
  return (
    <Field className={className}>
      <FieldLabel htmlFor={id}>{label}</FieldLabel>
      <div className="flex items-center gap-2">
        <Input
          id={id}
          readOnly
          value={shown}
          className="min-w-0 flex-1 truncate"
          // Selected, it can be copied by hand where the button cannot.
          onFocus={(event) => event.currentTarget.select()}
        />
        <Button
          type="button"
          size="icon"
          variant="secondary"
          aria-label={copied ? t("copied") : copyLabel}
          onClick={() => {
            const written = navigator.clipboard?.writeText(value);
            written?.then(
              () => setCopied(true),
              () => document.getElementById(id)?.focus(),
            );
            if (!written) {
              document.getElementById(id)?.focus();
            }
          }}
        >
          {copied ? <CheckIcon /> : <CopyIcon />}
        </Button>
        <span role="status" className="sr-only">
          {copied ? t("copied") : ""}
        </span>
      </div>
    </Field>
  );
}
