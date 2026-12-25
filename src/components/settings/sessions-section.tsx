"use client";

import { MonitorIcon, SmartphoneIcon } from "lucide-react";
import { useLocale, useTranslations } from "next-intl";
import { useState } from "react";
import { FormMessage, type SubmitResult } from "@/components/auth/form-parts";
import { SettingsSection } from "@/components/settings/settings-section";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Spinner } from "@/components/ui/spinner";
import { intlLocale } from "@/i18n/config";
import { deviceLabel, deviceOf, isHandheld } from "@/lib/auth/device-name";

export type SessionItem = {
  id: string;
  userAgent: string | null;
  ipAddress: string | null;
  lastActiveAt: Date;
  current: boolean;
};

export type SessionsSectionProps = {
  sessions: SessionItem[];
  onRevoke: (id: string) => Promise<SubmitResult>;
  onRevokeOthers: () => Promise<SubmitResult>;
};

export function SessionsSection({
  sessions,
  onRevoke,
  onRevokeOthers,
}: SessionsSectionProps) {
  const t = useTranslations("settings.sessions");
  const tErrors = useTranslations("errors");
  const timeFormat = new Intl.DateTimeFormat(intlLocale(useLocale()), {
    dateStyle: "medium",
    timeStyle: "short",
  });
  const [pending, setPending] = useState<string | null>(null);
  const [message, setMessage] = useState<{
    tone: "error" | "success";
    text: string;
  } | null>(null);
  const others = sessions.filter((item) => !item.current).length;

  async function run(
    key: string,
    action: () => Promise<SubmitResult>,
    success: string,
  ) {
    setPending(key);
    setMessage(null);
    try {
      const result = await action();
      setMessage(
        result.ok
          ? { tone: "success", text: success }
          : { tone: "error", text: result.error },
      );
    } catch {
      setMessage({ tone: "error", text: tErrors("generic") });
    } finally {
      setPending(null);
    }
  }

  return (
    <SettingsSection
      id="sessions"
      title={t("title")}
      description={t("description")}
      action={
        <Button
          size="sm"
          variant="secondary"
          disabled={others === 0 || pending !== null}
          onClick={() =>
            void run("others", onRevokeOthers, t("signedOutOthers"))
          }
        >
          {pending === "others" ? <Spinner /> : null}
          {t("signOutOthers")}
        </Button>
      }
    >
      {message ? (
        <FormMessage tone={message.tone}>{message.text}</FormMessage>
      ) : null}
      <ul className="flex flex-col divide-y divide-separator">
        {sessions.map((item) => {
          const device = deviceOf(item.userAgent);
          const label = deviceLabel(device, t);
          const active = timeFormat.format(item.lastActiveAt);
          const Icon = isHandheld(device) ? SmartphoneIcon : MonitorIcon;
          return (
            <li
              key={item.id}
              className="flex items-center gap-3 py-3 first:pt-0 last:pb-0"
            >
              <span className="flex size-9 shrink-0 items-center justify-center rounded-xl bg-default">
                <Icon aria-hidden className="size-4" />
              </span>
              <div className="flex min-w-0 flex-1 flex-col">
                <span className="flex items-center gap-2 font-medium text-sm">
                  <span className="truncate">{label}</span>
                  {item.current ? (
                    <Badge variant="soft" color="success" size="sm">
                      {t("thisDevice")}
                    </Badge>
                  ) : null}
                </span>
                <span className="truncate text-muted-foreground text-xs tabular-nums">
                  {item.ipAddress
                    ? t("activeFrom", { ip: item.ipAddress, time: active })
                    : t("active", { time: active })}
                </span>
              </div>
              {item.current ? null : (
                <Button
                  size="sm"
                  variant="ghost"
                  disabled={pending !== null}
                  onClick={() =>
                    void run(
                      item.id,
                      () => onRevoke(item.id),
                      t("signedOutOne"),
                    )
                  }
                  aria-label={t("signOutDevice", { device: label })}
                >
                  {pending === item.id ? <Spinner /> : null}
                  {t("signOut")}
                </Button>
              )}
            </li>
          );
        })}
      </ul>
    </SettingsSection>
  );
}
