"use client";

import { useLocale, useTranslations } from "next-intl";
import { useState } from "react";
import { InlineForm } from "@/components/inline-form";
import { Button } from "@/components/ui/button";
import { toast } from "@/components/ui/toast";
import type { ActionResult } from "@/lib/auth/action";
import { formatCredits } from "@/lib/credits/format";

/** "Have a gift code?" under the user's usage: opens to one field. */
export function RedeemCode({
  onRedeem,
  defaultOpen = false,
}: {
  onRedeem: (code: string) => Promise<ActionResult<{ creditMicros: number }>>;
  defaultOpen?: boolean;
}) {
  const t = useTranslations("gifts");
  const locale = useLocale();
  const [open, setOpen] = useState(defaultOpen);
  if (!open) {
    return (
      <Button
        type="button"
        variant="ghost"
        size="sm"
        // Its text lines up with the page's.
        className="-ms-3 self-start"
        onClick={() => setOpen(true)}
      >
        {t("field.open")}
      </Button>
    );
  }
  return (
    <InlineForm
      id="gift-code"
      type="text"
      label={t("field.label")}
      submitLabel={t("field.submit")}
      autoFocus={!defaultOpen}
      secret
      onSubmit={async (code) => {
        const result = await onRedeem(code);
        if (!result.ok) {
          return { ok: false, error: result.error };
        }
        toast.add({
          title: t("added", {
            amount: formatCredits(result.data.creditMicros, locale),
          }),
          type: "success",
        });
        setOpen(false);
        return { ok: true };
      }}
    />
  );
}
