"use client";

import { MonitorIcon, SmartphoneIcon } from "lucide-react";
import { useState } from "react";
import { FormMessage, type SubmitResult } from "@/components/auth/form-parts";
import { SettingsSection } from "@/components/settings/settings-section";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Spinner } from "@/components/ui/spinner";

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

const BROWSERS: [RegExp, string][] = [
  [/Edg\//, "Edge"],
  [/OPR\//, "Opera"],
  [/Firefox\//, "Firefox"],
  [/Chrome\//, "Chrome"],
  [/Safari\//, "Safari"],
];

const SYSTEMS: [RegExp, string][] = [
  [/iPhone|iPad|iPod/, "iOS"],
  [/Android/, "Android"],
  [/Mac OS X/, "macOS"],
  [/Windows/, "Windows"],
  [/CrOS/, "ChromeOS"],
  [/Linux/, "Linux"],
];

/** "Chrome on macOS" from a user agent, without a parsing library. */
function describeDevice(userAgent: string | null): {
  label: string;
  mobile: boolean;
} {
  if (!userAgent) {
    return { label: "Unknown device", mobile: false };
  }
  const browser =
    BROWSERS.find(([pattern]) => pattern.test(userAgent))?.[1] ?? "Browser";
  const os = SYSTEMS.find(([pattern]) => pattern.test(userAgent))?.[1];
  return {
    label: os ? `${browser} on ${os}` : browser,
    mobile: /Mobi|iPhone|Android/.test(userAgent),
  };
}

const timeFormat = new Intl.DateTimeFormat("en", {
  dateStyle: "medium",
  timeStyle: "short",
});

export function SessionsSection({
  sessions,
  onRevoke,
  onRevokeOthers,
}: SessionsSectionProps) {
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
      setMessage({ tone: "error", text: "Something went wrong. Try again." });
    } finally {
      setPending(null);
    }
  }

  return (
    <SettingsSection
      id="sessions"
      title="Where you're signed in"
      description="Sign out of devices you don't recognize, then change your password."
      action={
        <Button
          size="sm"
          variant="secondary"
          disabled={others === 0 || pending !== null}
          onClick={() =>
            void run("others", onRevokeOthers, "Signed out of other devices.")
          }
        >
          {pending === "others" ? <Spinner /> : null}
          Sign out other devices
        </Button>
      }
    >
      {message ? (
        <FormMessage tone={message.tone}>{message.text}</FormMessage>
      ) : null}
      <ul className="flex flex-col divide-y divide-separator">
        {sessions.map((item) => {
          const device = describeDevice(item.userAgent);
          const Icon = device.mobile ? SmartphoneIcon : MonitorIcon;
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
                  <span className="truncate">{device.label}</span>
                  {item.current ? (
                    <Badge variant="soft" color="success" size="sm">
                      This device
                    </Badge>
                  ) : null}
                </span>
                <span className="truncate text-muted-foreground text-xs tabular-nums">
                  {item.ipAddress ? `${item.ipAddress} · ` : ""}
                  Active {timeFormat.format(item.lastActiveAt)}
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
                      "Signed out of that device.",
                    )
                  }
                  aria-label={`Sign out ${device.label}`}
                >
                  {pending === item.id ? <Spinner /> : null}
                  Sign out
                </Button>
              )}
            </li>
          );
        })}
      </ul>
    </SettingsSection>
  );
}
