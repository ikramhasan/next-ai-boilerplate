"use client";

import { KeyRoundIcon, PlusIcon } from "lucide-react";
import { useLocale, useTranslations } from "next-intl";
import { useState } from "react";
import { FormMessage, type SubmitResult } from "@/components/auth/form-parts";
import { SettingsSection } from "@/components/settings/settings-section";
import { Button } from "@/components/ui/button";
import { Spinner } from "@/components/ui/spinner";
import { intlLocale } from "@/i18n/config";

export type PasskeyItem = {
  id: string;
  name: string | null;
  createdAt: Date | null;
  /** "singleDevice" or "multiDevice" (synced, e.g. iCloud Keychain). */
  deviceType: string;
};

/** Thrown back by actions that need the password re-entered first. */
export const REAUTH_FIELD = "reauth";

export type PasskeysSectionProps = {
  passkeys: PasskeyItem[];
  onAdd: () => Promise<SubmitResult>;
  onDelete: (id: string) => Promise<SubmitResult>;
  /** Called when an action reports `field: "reauth"`; resolves when done. */
  requestReauth: () => Promise<boolean>;
};

export function PasskeysSection({
  passkeys,
  onAdd,
  onDelete,
  requestReauth,
}: PasskeysSectionProps) {
  const t = useTranslations("settings.passkeys");
  const tErrors = useTranslations("errors");
  const dateFormat = new Intl.DateTimeFormat(intlLocale(useLocale()), {
    dateStyle: "medium",
  });
  const [pending, setPending] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  async function run(key: string, action: () => Promise<SubmitResult>) {
    setPending(key);
    setError(null);
    try {
      let result = await action();
      if (!result.ok && result.field === REAUTH_FIELD) {
        if (!(await requestReauth())) {
          return;
        }
        result = await action();
      }
      if (!result.ok) {
        setError(result.error);
      }
    } catch {
      setError(tErrors("generic"));
    } finally {
      setPending(null);
    }
  }

  return (
    <SettingsSection
      id="passkeys"
      title={t("title")}
      description={t("description")}
      action={
        <Button
          size="sm"
          variant="secondary"
          disabled={pending !== null}
          onClick={() => void run("add", onAdd)}
        >
          {pending === "add" ? <Spinner /> : <PlusIcon />}
          {t("add")}
        </Button>
      }
    >
      {error ? <FormMessage>{error}</FormMessage> : null}
      {passkeys.length === 0 ? (
        <p className="text-muted-foreground text-sm">{t("empty")}</p>
      ) : (
        <ul className="flex flex-col divide-y divide-separator">
          {passkeys.map((item) => {
            const kind = t(
              item.deviceType === "multiDevice" ? "synced" : "deviceOnly",
            );
            return (
              <li
                key={item.id}
                className="flex items-center gap-3 py-3 first:pt-0 last:pb-0"
              >
                <span className="flex size-9 shrink-0 items-center justify-center rounded-xl bg-default">
                  <KeyRoundIcon aria-hidden className="size-4" />
                </span>
                <div className="flex min-w-0 flex-1 flex-col">
                  <span className="truncate font-medium text-sm">
                    {item.name || t("unnamed")}
                  </span>
                  <span className="text-muted-foreground text-xs">
                    {item.createdAt
                      ? t("added", {
                          kind,
                          date: dateFormat.format(item.createdAt),
                        })
                      : kind}
                  </span>
                </div>
                <Button
                  size="sm"
                  variant="ghost"
                  disabled={pending !== null}
                  onClick={() => void run(item.id, () => onDelete(item.id))}
                  aria-label={
                    item.name
                      ? t("removeNamed", { name: item.name })
                      : t("removeUnnamed")
                  }
                >
                  {pending === item.id ? <Spinner /> : null}
                  {t("remove")}
                </Button>
              </li>
            );
          })}
        </ul>
      )}
    </SettingsSection>
  );
}
