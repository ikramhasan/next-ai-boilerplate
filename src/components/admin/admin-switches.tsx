"use client";

import { MessageSquareIcon, UserPlusIcon } from "lucide-react";
import { useRouter } from "next/navigation";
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
import { formatDateTime } from "./admin-format";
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

const COPY: Record<
  SwitchName,
  {
    title: string;
    icon: typeof UserPlusIcon;
    on: string;
    off: string;
    effectOn: string;
    effectOff: string;
    turnOff: { title: string; body: string; confirm: string; done: string };
    turnOn: { title: string; body: string; confirm: string; done: string };
  }
> = {
  signups: {
    title: "Sign-ups",
    icon: UserPlusIcon,
    on: "Open",
    off: "Closed",
    effectOn: "Anyone can create an account.",
    effectOff:
      "No one can create an account. The sign-up page says so; existing accounts sign in as usual.",
    turnOff: {
      title: "Close sign-ups?",
      body: "No new accounts can be created, by any method, until you open them again. The sign-up page tells visitors so. Everyone who already has an account keeps signing in and chatting.",
      confirm: "Close sign-ups",
      done: "Sign-ups are closed",
    },
    turnOn: {
      title: "Open sign-ups?",
      body: "Anyone can create an account again, right away.",
      confirm: "Open sign-ups",
      done: "Sign-ups are open",
    },
  },
  chat: {
    title: "Chat",
    icon: MessageSquareIcon,
    on: "Running",
    off: "Paused",
    effectOn: "Everyone can start new answers.",
    effectOff:
      "No one can start a new answer, admins included. Answers already running finish.",
    turnOff: {
      title: "Pause chat for everyone?",
      body: "No one can send a message or start an answer until you resume it, admins included. Answers already being written finish. People can still sign in and read their chats.",
      confirm: "Pause chat",
      done: "Chat is paused for everyone",
    },
    turnOn: {
      title: "Resume chat?",
      body: "Everyone can send messages again, right away.",
      confirm: "Resume chat",
      done: "Chat is running again",
    },
  },
};

function ShownIcon({ name }: { name: SwitchName }) {
  const Icon = COPY[name].icon;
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
  const copy = target ? COPY[shown.name].turnOn : COPY[shown.name].turnOff;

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
        toast.add({ title: copy.done, type: "success" });
        setAsking(null);
        router.refresh();
      } else if (!("cancelled" in result)) {
        setError(result.error);
      }
    } catch {
      setError("Something went wrong. Try again.");
    }
    setPending(false);
  }

  return (
    <>
      <ul className="flex flex-col overflow-hidden rounded-3xl bg-surface shadow-surface">
        {(["chat", "signups"] as const).map((name) => {
          const on = state[name];
          const { title, icon: Icon } = COPY[name];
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
                    {title}
                  </span>
                  <Badge
                    variant="soft"
                    color={on ? "success" : "warning"}
                    size="sm"
                  >
                    {on ? COPY[name].on : COPY[name].off}
                  </Badge>
                </span>
                <span className="text-pretty text-muted-foreground text-sm">
                  {on ? COPY[name].effectOn : COPY[name].effectOff}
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
          Last changed {formatDateTime(updatedAt)}. Every change is in the audit
          log.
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
              <DialogTitle>{copy.title}</DialogTitle>
            </DialogHeader>
            <DialogBody className="flex flex-col gap-3">
              <p className="text-pretty">{copy.body}</p>
              {error ? <FieldError>{error}</FieldError> : null}
            </DialogBody>
            <DialogFooter>
              <Button
                type="button"
                variant="tertiary"
                disabled={pending}
                onClick={() => setAsking(null)}
              >
                Cancel
              </Button>
              <Button type="submit" disabled={pending}>
                {pending ? <Spinner /> : null}
                {copy.confirm}
              </Button>
            </DialogFooter>
          </form>
        </DialogContent>
      </Dialog>
      {dialog}
    </>
  );
}
