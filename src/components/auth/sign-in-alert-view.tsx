"use client";

import {
  CircleAlertIcon,
  CircleCheckIcon,
  MonitorIcon,
  SmartphoneIcon,
} from "lucide-react";
import { useLocale, useTranslations } from "next-intl";
import { useEffect, useRef, useState, useSyncExternalStore } from "react";
import { AuthCard, AuthLink } from "@/components/auth/auth-card";
import { FormMessage, type SubmitResult } from "@/components/auth/form-parts";
import { Badge } from "@/components/ui/badge";
import { Button, buttonVariants } from "@/components/ui/button";
import { Spinner } from "@/components/ui/spinner";
import { intlLocale } from "@/i18n/config";
import { Link } from "@/i18n/navigation";
import { deviceLabel, isHandheld } from "@/lib/auth/device-name";
import type { SignInAlert } from "@/lib/auth/sign-in-alert-types";

/*
 * The page behind a new sign-in email's link: which device, one button, and
 * then what keeps them out. Presentational; safe in stories.
 */

export function SignInAlertView({
  alert,
  onSignOut,
}: {
  alert: SignInAlert;
  /** Resolves once done; the page then shows the alert as ended. */
  onSignOut: () => Promise<SubmitResult>;
}) {
  // Signed out on this page: focus moves to the outcome, for screen readers
  // and the keyboard (the button that had it is gone).
  const [used, setUsed] = useState(false);
  if (alert.status === "open") {
    return (
      <OpenAlert
        devices={alert.devices}
        onSignOut={async () => {
          const result = await onSignOut();
          setUsed(result.ok);
          return result;
        }}
      />
    );
  }
  return alert.status === "ended" ? (
    <EndedAlert alert={alert} focus={used} />
  ) : (
    <InvalidAlert />
  );
}

type OpenDevices = Extract<SignInAlert, { status: "open" }>["devices"];

function OpenAlert({
  devices,
  onSignOut,
}: {
  devices: OpenDevices;
  onSignOut: () => Promise<SubmitResult>;
}) {
  const t = useTranslations("auth.signInAlert");
  const tSessions = useTranslations("settings.sessions");
  const [pending, setPending] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function signOut() {
    setPending(true);
    setError(null);
    const result = await onSignOut();
    // On success the page is replaced: the button stays busy until then.
    if (!result.ok) {
      setPending(false);
      setError(result.error);
    }
  }

  return (
    <AuthCard title={t("open.title", { count: devices.length })}>
      <ul className="flex flex-col divide-y divide-separator">
        {devices.map((device) => {
          const Icon = isHandheld(device) ? SmartphoneIcon : MonitorIcon;
          return (
            <li
              key={device.id}
              className="flex items-center gap-3 py-3 first:pt-0 last:pb-0"
            >
              <span className="flex size-9 shrink-0 items-center justify-center rounded-xl bg-default">
                <Icon aria-hidden className="size-4" />
              </span>
              <div className="flex min-w-0 flex-1 flex-col">
                <span className="flex flex-wrap items-center gap-x-2 font-medium text-sm">
                  {deviceLabel(device, tSessions)}
                  {device.current ? (
                    <Badge variant="soft" color="success" size="sm">
                      {tSessions("thisDevice")}
                    </Badge>
                  ) : null}
                </span>
                <LocalTime at={device.at} />
              </div>
            </li>
          );
        })}
      </ul>
      {error ? <FormMessage>{error}</FormMessage> : null}
      <Button
        className="w-full"
        disabled={pending}
        onClick={() => void signOut()}
      >
        {pending ? <Spinner /> : null}
        {t("open.action")}
      </Button>
    </AuthCard>
  );
}

function EndedAlert({
  alert: { hasPassword, passkeyAdded },
  focus,
}: {
  alert: Extract<SignInAlert, { status: "ended" }>;
  focus: boolean;
}) {
  const t = useTranslations("auth.signInAlert.ended");
  const heading = useRef<HTMLHeadingElement>(null);
  useEffect(() => {
    if (focus) {
      heading.current?.focus({ preventScroll: true });
    }
  }, [focus]);
  return (
    <AuthCard
      icon={
        <span className="flex size-12 items-center justify-center rounded-full bg-success-soft text-success-soft-foreground">
          <CircleCheckIcon aria-hidden className="size-6" />
        </span>
      }
      title={
        <h1 ref={heading} tabIndex={-1} className="outline-none">
          {t("title")}
        </h1>
      }
      description={hasPassword ? t("password") : t("noPassword")}
      footer={
        passkeyAdded
          ? t.rich("passkey", {
              link: (chunks) => (
                <AuthLink href="/settings/security#passkeys">{chunks}</AuthLink>
              ),
            })
          : undefined
      }
    >
      <Link
        href={hasPassword ? "/forgot-password" : "/settings/security"}
        className={buttonVariants({ className: "w-full" })}
      >
        {hasPassword ? t("reset") : t("review")}
      </Link>
    </AuthCard>
  );
}

function InvalidAlert() {
  const t = useTranslations("auth.signInAlert.invalid");
  return (
    <AuthCard
      icon={
        <span className="flex size-12 items-center justify-center rounded-full bg-danger-soft text-danger-soft-foreground">
          <CircleAlertIcon aria-hidden className="size-6" />
        </span>
      }
      title={t("title")}
      description={t("description")}
    >
      <Link
        href="/settings/security#sessions"
        className={buttonVariants({ className: "w-full" })}
      >
        {t("action")}
      </Link>
    </AuthCard>
  );
}

const subscribe = () => () => undefined;

/**
 * When, in the reader's own time zone. The server does not know it and
 * renders UTC, saying so; the browser swaps its own in after hydration.
 */
function LocalTime({ at }: { at: Date }) {
  const locale = intlLocale(useLocale());
  const format = (timeZone?: string) =>
    new Intl.DateTimeFormat(locale, {
      dateStyle: "medium",
      timeStyle: "short",
      timeZone,
    }).format(at);
  const text = useSyncExternalStore(
    subscribe,
    () => format(),
    () => `${format("UTC")} UTC`,
  );
  return (
    <time
      dateTime={at.toISOString()}
      className="text-muted-foreground text-xs tabular-nums"
    >
      {text}
    </time>
  );
}
