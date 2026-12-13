"use client";

import { KeyRoundIcon, PlusIcon } from "lucide-react";
import { useState } from "react";
import { FormMessage, type SubmitResult } from "@/components/auth/form-parts";
import { SettingsSection } from "@/components/settings/settings-section";
import { Button } from "@/components/ui/button";
import { Spinner } from "@/components/ui/spinner";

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

const dateFormat = new Intl.DateTimeFormat("en", { dateStyle: "medium" });

export function PasskeysSection({
  passkeys,
  onAdd,
  onDelete,
  requestReauth,
}: PasskeysSectionProps) {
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
      setError("Something went wrong. Try again.");
    } finally {
      setPending(null);
    }
  }

  return (
    <SettingsSection
      id="passkeys"
      title="Passkeys"
      description="Sign in with your fingerprint, face or device PIN instead of a password."
      action={
        <Button
          size="sm"
          variant="secondary"
          disabled={pending !== null}
          onClick={() => void run("add", onAdd)}
        >
          {pending === "add" ? <Spinner /> : <PlusIcon />}
          Add passkey
        </Button>
      }
    >
      {error ? <FormMessage>{error}</FormMessage> : null}
      {passkeys.length === 0 ? (
        <p className="text-muted-foreground text-sm">No passkeys yet.</p>
      ) : (
        <ul className="flex flex-col divide-y divide-separator">
          {passkeys.map((item) => (
            <li
              key={item.id}
              className="flex items-center gap-3 py-3 first:pt-0 last:pb-0"
            >
              <span className="flex size-9 shrink-0 items-center justify-center rounded-xl bg-default">
                <KeyRoundIcon aria-hidden className="size-4" />
              </span>
              <div className="flex min-w-0 flex-1 flex-col">
                <span className="truncate font-medium text-sm">
                  {item.name || "Passkey"}
                </span>
                <span className="text-muted-foreground text-xs">
                  {item.deviceType === "multiDevice"
                    ? "Synced"
                    : "This device only"}
                  {item.createdAt
                    ? ` · Added ${dateFormat.format(item.createdAt)}`
                    : ""}
                </span>
              </div>
              <Button
                size="sm"
                variant="ghost"
                disabled={pending !== null}
                onClick={() => void run(item.id, () => onDelete(item.id))}
                aria-label={`Remove ${item.name || "passkey"}`}
              >
                {pending === item.id ? <Spinner /> : null}
                Remove
              </Button>
            </li>
          ))}
        </ul>
      )}
    </SettingsSection>
  );
}
