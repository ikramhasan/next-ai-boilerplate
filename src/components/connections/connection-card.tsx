"use client";

import { cn } from "cn";
import {
  CheckIcon,
  MoreHorizontalIcon,
  SparklesIcon,
  UnplugIcon,
} from "lucide-react";
import { useTranslations } from "next-intl";
import { useLayoutEffect, useRef, useState } from "react";
import {
  AlertDialog,
  AlertDialogBody,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogMedia,
  AlertDialogTitle,
} from "@/components/ui/alert-dialog";
import { Button } from "@/components/ui/button";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { Spinner } from "@/components/ui/spinner";
import type { ConnectionStatus } from "@/lib/connections/types";
import { ConnectButton } from "./connect-button";
import { ConnectionLogo } from "./connection-logo";

/*
 * One app of the catalogue: logo, name, description (three lines, with
 * "More" when there is more), and what the user can do: Connect, the
 * Connected state with Disconnect behind a menu, or nothing at all for an
 * app that needs no sign-in. Every card has the same height until its
 * description is expanded, so the grid and its skeleton line up.
 */

export interface ConnectionCardItem {
  slug: string;
  name: string;
  description: string;
  logoUrl: string | null;
  status: ConnectionStatus;
}

export function ConnectionCard({
  item,
  returnTo,
  onDisconnect,
}: {
  item: ConnectionCardItem;
  /** The page to come back to after connecting. */
  returnTo: string;
  /** Resolves true when the app was disconnected (the dialog closes). */
  onDisconnect: (item: ConnectionCardItem) => Promise<boolean>;
}) {
  return (
    <li
      data-testid="connection-card"
      data-slug={item.slug}
      data-status={item.status}
      className="flex min-w-0 flex-col gap-3 rounded-3xl bg-surface p-4 shadow-surface"
    >
      <div className="flex min-w-0 items-center gap-3">
        <ConnectionLogo name={item.name} logoUrl={item.logoUrl} />
        <h3
          className="line-clamp-2 min-w-0 flex-1 text-pretty font-medium text-foreground text-sm [overflow-wrap:anywhere]"
          title={item.name}
        >
          {item.name}
        </h3>
      </div>
      <Description text={item.description} />
      <div className="mt-auto flex min-h-9 items-center justify-between gap-2 md:min-h-8">
        <StatusLabel status={item.status} />
        <CardAction
          item={item}
          returnTo={returnTo}
          onDisconnect={onDisconnect}
        />
      </div>
    </li>
  );
}

function CardAction({
  item,
  returnTo,
  onDisconnect,
}: {
  item: ConnectionCardItem;
  returnTo: string;
  onDisconnect: (item: ConnectionCardItem) => Promise<boolean>;
}) {
  if (item.status === "not-connected") {
    return (
      <ConnectButton toolkit={item.slug} name={item.name} returnTo={returnTo} />
    );
  }
  if (item.status === "connected") {
    return <ConnectedMenu item={item} onDisconnect={onDisconnect} />;
  }
  return null;
}

function StatusLabel({ status }: { status: ConnectionStatus }) {
  const t = useTranslations("connections.card");
  if (status === "connected") {
    return (
      <span className="inline-flex items-center gap-1.5 font-medium text-sm text-success-soft-foreground">
        <CheckIcon aria-hidden className="size-4" />
        {t("connected")}
      </span>
    );
  }
  if (status === "ready") {
    return (
      <span className="inline-flex items-center gap-1.5 text-muted-foreground text-sm">
        <SparklesIcon aria-hidden className="size-4" />
        {t("ready")}
      </span>
    );
  }
  return <span />;
}

/** Three lines, then "More" to read the rest in place. */
function Description({ text }: { text: string }) {
  const t = useTranslations("connections.card");
  const ref = useRef<HTMLParagraphElement>(null);
  const [expanded, setExpanded] = useState(false);
  const [clamped, setClamped] = useState(false);
  useLayoutEffect(() => {
    const element = ref.current;
    if (!element) {
      return;
    }
    const measure = () => {
      if (!element.dataset.expanded) {
        setClamped(element.scrollHeight > element.clientHeight + 1);
      }
    };
    measure();
    const observer = new ResizeObserver(measure);
    observer.observe(element);
    return () => observer.disconnect();
  }, []);
  if (!text.trim()) {
    return (
      <p className="min-h-[calc(3lh+1.25rem)] text-muted-foreground/70 text-sm italic">
        {t("noDescription")}
      </p>
    );
  }
  return (
    <div className="flex min-h-[calc(3lh+1.25rem)] flex-col items-start text-sm">
      <p
        ref={ref}
        data-expanded={expanded || undefined}
        className={cn(
          "text-pretty text-muted-foreground [overflow-wrap:anywhere]",
          !expanded && "line-clamp-3",
        )}
      >
        {text}
      </p>
      {clamped || expanded ? (
        <button
          type="button"
          aria-expanded={expanded}
          onClick={() => setExpanded((value) => !value)}
          className="relative h-5 rounded-md font-medium text-foreground text-xs outline-none after:absolute after:-inset-x-2 after:-inset-y-1.5 hover:underline focus-visible:focus-ring"
        >
          {expanded ? t("less") : t("more")}
        </button>
      ) : null}
    </div>
  );
}

function ConnectedMenu({
  item,
  onDisconnect,
}: {
  item: ConnectionCardItem;
  onDisconnect: (item: ConnectionCardItem) => Promise<boolean>;
}) {
  const t = useTranslations("connections.card");
  const [open, setOpen] = useState(false);
  const [busy, setBusy] = useState(false);
  return (
    <>
      <DropdownMenu>
        <DropdownMenuTrigger
          render={
            <Button
              variant="ghost"
              size="icon-sm"
              aria-label={t("options", { name: item.name })}
            />
          }
        >
          <MoreHorizontalIcon />
        </DropdownMenuTrigger>
        <DropdownMenuContent align="end">
          <DropdownMenuItem variant="destructive" onClick={() => setOpen(true)}>
            <UnplugIcon />
            {t("disconnect")}
          </DropdownMenuItem>
        </DropdownMenuContent>
      </DropdownMenu>
      <AlertDialog
        open={open}
        onOpenChange={(next) => {
          if (!busy) {
            setOpen(next);
          }
        }}
      >
        <AlertDialogContent className="sm:max-w-100">
          <AlertDialogHeader>
            <AlertDialogMedia status="danger">
              <UnplugIcon />
            </AlertDialogMedia>
            <AlertDialogTitle className="text-pretty [overflow-wrap:anywhere]">
              {t("disconnectTitle", { name: item.name })}
            </AlertDialogTitle>
          </AlertDialogHeader>
          <AlertDialogBody>
            <p className="text-pretty">{t("disconnectBody")}</p>
          </AlertDialogBody>
          <AlertDialogFooter>
            <AlertDialogCancel disabled={busy}>{t("cancel")}</AlertDialogCancel>
            <Button
              variant="destructive"
              aria-disabled={busy || undefined}
              onClick={async () => {
                if (busy) {
                  return;
                }
                setBusy(true);
                try {
                  if (await onDisconnect(item)) {
                    setOpen(false);
                  }
                } finally {
                  setBusy(false);
                }
              }}
            >
              {busy ? <Spinner size="sm" /> : null}
              {t("disconnect")}
            </Button>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </>
  );
}
