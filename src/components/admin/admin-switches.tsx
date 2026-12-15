"use client";

import { MessageSquareIcon, UserPlusIcon } from "lucide-react";
import { useRouter } from "next/navigation";
import { useTranslations } from "next-intl";
import { type FormEvent, useState } from "react";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogBody,
  DialogContent,
  DialogFooter,
  DialogHeader,
  DialogIcon,
  DialogTitle,
} from "@/components/ui/dialog";
import { FieldError } from "@/components/ui/field";
import { Spinner } from "@/components/ui/spinner";
import { Switch } from "@/components/ui/switch";
import { toast } from "@/components/ui/toast";
import { setChatEnabled, setSignupsEnabled } from "@/lib/admin/actions";
import type { ActionResult } from "@/lib/auth/action";
import { useAdminFormat } from "./use-admin-format";
import { type ConfirmPassword, useAdminSudo } from "./use-admin-sudo";

/*
 * The two app switches. Flipping one asks first, with a plain statement of
 * what changes for whom, then the password if the server wants it; the
 * switch only moves once the server agreed (the page refreshes).
 */

type SwitchName = "signups" | "chat";

export interface AdminSwitchHandlers {
  setSignupsEnabled: typeof setSignupsEnabled;
  setChatEnabled: typeof setChatEnabled;
  confirmPassword?: ConfirmPassword;
}

const SERVER_ACTIONS: AdminSwitchHandlers = {
  setSignupsEnabled,
  setChatEnabled,
};

/** Words: `admin.switches.<name>`. */
const ICONS: Record<SwitchName, typeof UserPlusIcon> = {
  signups: UserPlusIcon,
  chat: MessageSquareIcon,
};

function ShownIcon({ name }: { name: SwitchName }) {
  const Icon = ICONS[name];
  return <Icon />;
}

export function AdminSwitches({
  signupsEnabled,
  chatEnabled,
  updatedAt,
  adminEmail,
  handlers = SERVER_ACTIONS,
}: {
  signupsEnabled: boolean;
  chatEnabled: boolean;
  updatedAt: Date | string | null;
  adminEmail?: string;
  handlers?: AdminSwitchHandlers;
}) {
  const t = useTranslations("admin.switches");
  const tCommon = useTranslations("common");
  const tErrors = useTranslations("errors");
  const format = useAdminFormat();
  const router = useRouter();
  const [asking, setAsking] = useState<SwitchName | null>(null);
  const [pending, setPending] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const { runSudo, dialog } = useAdminSudo({
    email: adminEmail,
    confirm: handlers.confirmPassword,
  });
  const state: Record<SwitchName, boolean> = {
    signups: signupsEnabled,
    chat: chatEnabled,
  };
  // The dialog keeps its words while it closes.
  const [shown, setShown] = useState<{ name: SwitchName; target: boolean }>({
    name: "chat",
    target: false,
  });
  if (asking && (asking !== shown.name || !state[asking] !== shown.target)) {
    setShown({ name: asking, target: !state[asking] });
  }
  const target = shown.target;
  const step = `${shown.name}.${target ? "turnOn" : "turnOff"}` as const;

  async function confirm(event: FormEvent) {
    event.preventDefault();
    if (!asking) {
      return;
    }
    setPending(true);
    setError(null);
    const action: () => Promise<ActionResult<{ enabled: boolean }>> =
      asking === "signups"
        ? () => handlers.setSignupsEnabled({ enabled: target })
        : () => handlers.setChatEnabled({ enabled: target });
    try {
      const result = await runSudo(action);
      if (result.ok) {
        toast.add({ title: t(`${step}.done`), type: "success" });
        setAsking(null);
        router.refresh();
      } else if (!("cancelled" in result)) {
        setError(result.error);
      }
    } catch {
      setError(tErrors("generic"));
    }
    setPending(false);
  }

  return (
    <>
      <ul className="flex flex-col overflow-hidden rounded-3xl bg-surface shadow-surface">
        {(["chat", "signups"] as const).map((name) => {
          const on = state[name];
          const Icon = ICONS[name];
          return (
            <li
              key={name}
              className="flex items-start gap-4 border-separator border-b p-4 last:border-b-0 sm:items-center sm:p-5"
              data-testid={`admin-switch-${name}`}
            >
              <span className="flex size-10 shrink-0 items-center justify-center rounded-2xl bg-default text-foreground">
                <Icon aria-hidden className="size-5" />
              </span>
              <div className="flex min-w-0 flex-1 flex-col gap-0.5">
                <span className="flex flex-wrap items-center gap-2">
                  <span
                    id={`switch-${name}`}
                    className="font-medium text-foreground text-sm"
                  >
                    {t(`${name}.title`)}
                  </span>
                  <Badge
                    variant="soft"
                    color={on ? "success" : "warning"}
                    size="sm"
                  >
                    {on ? t(`${name}.on`) : t(`${name}.off`)}
                  </Badge>
                </span>
                <span className="text-pretty text-muted-foreground text-sm">
                  {on ? t(`${name}.effectOn`) : t(`${name}.effectOff`)}
                </span>
              </div>
              <Switch
                aria-labelledby={`switch-${name}`}
                checked={on}
                onCheckedChange={() => {
                  setError(null);
                  setAsking(name);
                }}
                className="mt-2.5 sm:mt-0"
              />
            </li>
          );
        })}
      </ul>
      {updatedAt ? (
        <p className="text-muted-foreground text-xs">
          {t("lastChanged", { date: format.dateTime(updatedAt) })}
        </p>
      ) : null}
      <Dialog
        open={asking !== null}
        onOpenChange={(next) => {
          if (!(next || pending)) {
            setAsking(null);
          }
        }}
      >
        <DialogContent className="sm:max-w-[420px]">
          <form onSubmit={confirm} className="contents">
            <DialogHeader>
              <DialogIcon
                className={
                  target
                    ? undefined
                    : "bg-warning-soft text-warning-soft-foreground"
                }
              >
                <ShownIcon name={shown.name} />
              </DialogIcon>
              <DialogTitle>{t(`${step}.title`)}</DialogTitle>
            </DialogHeader>
            <DialogBody className="flex flex-col gap-3">
              <p className="text-pretty">{t(`${step}.body`)}</p>
              {error ? <FieldError>{error}</FieldError> : null}
            </DialogBody>
            <DialogFooter>
              <Button
                type="button"
                variant="tertiary"
                disabled={pending}
                onClick={() => setAsking(null)}
              >
                {tCommon("actions.cancel")}
              </Button>
              <Button type="submit" disabled={pending}>
                {pending ? <Spinner /> : null}
                {t(`${step}.confirm`)}
              </Button>
            </DialogFooter>
          </form>
        </DialogContent>
      </Dialog>
      {dialog}
    </>
  );
}
