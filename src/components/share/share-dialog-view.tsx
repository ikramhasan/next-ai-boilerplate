"use client";

import { cn } from "cn";
import {
  CheckIcon,
  CopyIcon,
  GlobeIcon,
  LockIcon,
  MailWarningIcon,
  XIcon,
} from "lucide-react";
import { useTranslations } from "next-intl";
import { useEffect, useId, useRef, useState } from "react";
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
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { Skeleton } from "@/components/ui/skeleton";
import { Spinner } from "@/components/ui/spinner";
import {
  Tooltip,
  TooltipContent,
  TooltipTrigger,
} from "@/components/ui/tooltip";
import type { ChatShareState } from "@/lib/sharing/types";
import type { EmailChip } from "./share-dialog-emails";
import { InviteForm } from "./share-dialog-invite";

/*
 * The share dialog, presentational, in the familiar shape: the invite row,
 * the people who have access, one access control, a line when newer
 * messages are not shared yet, and "Stop sharing" / "Copy link". Text only
 * where something must be fixed. Every control shows its own pending state;
 * the container (`share-dialog.tsx`) fetches the share and runs the actions.
 */

export type ShareDialogLoad =
  /** `shared`: what the list says, so the skeleton has the right shape. */
  | { status: "loading"; shared: boolean }
  | { status: "error" }
  | { status: "ready"; share: ChatShareState | null };

export interface ShareDialogPending {
  invite: boolean;
  access: boolean;
  update: boolean;
  stop: boolean;
  /** Addresses being removed. */
  removing: readonly string[];
  /** The access being switched to, shown at once (optimistic). */
  publicTarget?: boolean | null;
}

export const IDLE: ShareDialogPending = {
  invite: false,
  access: false,
  update: false,
  stop: false,
  removing: [],
};

/**
 * The outcome of the last change, said inside the dialog: a toast would
 * sit over the dialog's own buttons. A success is already visible where it
 * happened, so it is only announced; a failure is one line above the footer.
 */
export interface ShareDialogStatus {
  tone: "success" | "error";
  text: string;
}

export interface ShareDialogContentProps {
  load: ShareDialogLoad;
  pending?: ShareDialogPending;
  status?: ShareDialogStatus | null;
  /** The server's refusal of the last invitation, in words. */
  inviteError?: string | null;
  /** Resolves true when the invitations went out (the chips are cleared). */
  onInvite: (emails: string[]) => Promise<boolean>;
  onRemove: (email: string) => void;
  onSetPublic: (isPublic: boolean) => void;
  onUpdateSnapshot: () => void;
  onStopSharing: () => void;
  onRetry: () => void;
  /** Stories only: chips already in the field. */
  initialChips?: EmailChip[];
  /** Stories only: show the clipboard fallback as if copying had failed. */
  initialCopyFailed?: boolean;
  /** In the dialog: the address field takes the focus when it appears. */
  focusOnLoad?: boolean;
}

// --- People with access ------------------------------------------------------------

function EmailNotSent() {
  const t = useTranslations("sharing.people");
  return (
    <Tooltip>
      <TooltipTrigger
        delay={150}
        aria-label={t("emailFailed")}
        className="relative flex size-6 shrink-0 items-center justify-center rounded-lg text-warning outline-none after:absolute after:-inset-1.5 focus-visible:focus-ring"
      >
        <MailWarningIcon className="size-4" aria-hidden="true" />
      </TooltipTrigger>
      <TooltipContent>{t("emailFailed")}</TooltipContent>
    </Tooltip>
  );
}

function People({
  share,
  removing,
  onRemove,
}: {
  share: ChatShareState;
  removing: readonly string[];
  onRemove: (email: string) => void;
}) {
  const t = useTranslations("sharing.people");
  if (share.recipients.length === 0) {
    return null;
  }
  return (
    <ul
      aria-label={t("label")}
      // Fifty people scroll here, so the footer stays in reach.
      className="-mx-[3px] flex max-h-[min(15rem,35dvh)] flex-col overflow-y-auto overscroll-contain px-[3px] scrollbar-thin"
    >
      {share.recipients.map((recipient) => {
        const busy = removing.includes(recipient.email);
        return (
          <li
            key={recipient.email}
            data-busy={busy || undefined}
            className="flex min-h-10 items-center gap-2 transition-opacity duration-150 data-busy:opacity-60"
          >
            <span
              className="min-w-0 flex-1 truncate text-sm text-foreground"
              title={recipient.email}
            >
              {recipient.email}
            </span>
            {recipient.emailed ? null : <EmailNotSent />}
            <Button
              variant="ghost"
              size="icon-sm"
              // Every row while one is going: the list closes up under
              // the pointer, and a second click must not remove the next
              // person.
              disabled={removing.length > 0}
              aria-label={t("remove", { email: recipient.email })}
              onClick={() => onRemove(recipient.email)}
              // Within the list's 3px gutter: any further and the list
              // scrolls sideways.
              className="-me-[3px] text-muted-foreground hover:text-danger"
            >
              {busy ? <Spinner size="sm" /> : <XIcon />}
            </Button>
          </li>
        );
      })}
    </ul>
  );
}

// --- Access ---------------------------------------------------------------------------

const ACCESS = {
  restricted: { Icon: LockIcon, label: "restricted" },
  public: { Icon: GlobeIcon, label: "public" },
} as const;

function Access({
  isPublic,
  pending,
  onSetPublic,
}: {
  isPublic: boolean;
  pending: boolean;
  onSetPublic: (isPublic: boolean) => void;
}) {
  const t = useTranslations("sharing.access");
  const items = (["restricted", "public"] as const).map((value) => ({
    value,
    label: t(ACCESS[value].label),
  }));
  return (
    <Select
      items={items}
      value={isPublic ? "public" : "restricted"}
      disabled={pending}
      onValueChange={(value) => {
        const next = value === "public";
        if (next !== isPublic) {
          onSetPublic(next);
        }
      }}
    >
      <SelectTrigger aria-label={t("label")} className="w-full">
        <SelectValue>
          {(value: keyof typeof ACCESS) => {
            const { Icon, label } = ACCESS[value];
            return (
              <>
                {pending ? (
                  <Spinner size="sm" className="text-muted-foreground" />
                ) : (
                  <Icon className="text-muted-foreground" aria-hidden="true" />
                )}
                {t(label)}
              </>
            );
          }}
        </SelectValue>
      </SelectTrigger>
      <SelectContent>
        {items.map(({ value, label }) => {
          const { Icon } = ACCESS[value];
          return (
            <SelectItem key={value} value={value}>
              <Icon className="text-muted-foreground" aria-hidden="true" />
              {label}
            </SelectItem>
          );
        })}
      </SelectContent>
    </Select>
  );
}

// --- Newer messages ---------------------------------------------------------------------

function Outdated({
  updating,
  onUpdate,
}: {
  updating: boolean;
  onUpdate: () => void;
}) {
  const t = useTranslations("sharing.link");
  return (
    <div className="flex items-center gap-3">
      <p className="min-w-0 flex-1 text-sm text-pretty text-muted-foreground">
        {t("outdated")}
      </p>
      <Button
        size="sm"
        variant="tertiary"
        disabled={updating}
        aria-busy={updating || undefined}
        onClick={onUpdate}
        className="shrink-0"
      >
        <span className={cn(updating && "invisible")}>{t("update")}</span>
        {updating ? (
          <Spinner size="sm" className="absolute inset-0 m-auto" />
        ) : null}
      </Button>
    </div>
  );
}

// --- Copy link --------------------------------------------------------------------------

function copyShortcut(): string {
  return /Mac|iPhone|iPad/.test(navigator.userAgent) ? "⌘C" : "Ctrl+C";
}

function useCopyLink(url: string, initialFailed: boolean) {
  const [copied, setCopied] = useState(false);
  const [failed, setFailed] = useState(initialFailed);
  useEffect(() => {
    if (!copied) {
      return;
    }
    const timer = setTimeout(() => setCopied(false), 2000);
    return () => clearTimeout(timer);
  }, [copied]);
  async function copy() {
    try {
      if (!navigator.clipboard) {
        throw new Error("No clipboard");
      }
      await navigator.clipboard.writeText(url);
      setFailed(false);
      setCopied(true);
    } catch {
      setFailed(true);
    }
  }
  return { copied, failed, copy };
}

/** Only when the clipboard refused: the link, selected, to copy by hand. */
function CopyFallback({ url }: { url: string }) {
  const t = useTranslations("sharing.link");
  const id = useId();
  const inputRef = useRef<HTMLInputElement>(null);
  const [shortcut, setShortcut] = useState("Ctrl+C");
  useEffect(() => {
    setShortcut(copyShortcut());
    inputRef.current?.focus();
    inputRef.current?.select();
  }, []);
  return (
    <div className="flex flex-col gap-2">
      <input
        ref={inputRef}
        readOnly
        value={url}
        aria-label={t("label")}
        aria-describedby={id}
        onFocus={(event) => event.currentTarget.select()}
        className="h-9 w-full min-w-0 truncate rounded-(--field-radius) bg-field px-3 text-base text-field-foreground shadow-field outline-none focus-visible:focus-field-ring sm:text-sm"
      />
      <p id={id} role="alert" className="text-sm text-danger-soft-foreground">
        {t("copyFailed", { key: shortcut })}
      </p>
    </div>
  );
}

function CopyLinkButton({
  copied,
  onCopy,
}: {
  copied: boolean;
  onCopy: () => void;
}) {
  const t = useTranslations("sharing.link");
  const fade =
    "absolute inset-0 size-4 [transition:opacity_200ms_cubic-bezier(0.2,0,0,1),scale_200ms_cubic-bezier(0.2,0,0,1),filter_200ms_cubic-bezier(0.2,0,0,1)] motion-reduce:transition-none";
  return (
    <Button onClick={onCopy} aria-live="polite">
      <span className="relative size-4" aria-hidden="true">
        <CopyIcon
          className={cn(fade, copied && "scale-25 opacity-0 blur-[4px]")}
        />
        <CheckIcon
          className={cn(fade, !copied && "scale-25 opacity-0 blur-[4px]")}
        />
      </span>
      {/* Both labels take the same cell, so the button keeps the wider
          one's width in either language. */}
      <span className="grid text-start">
        <span className={cn("col-start-1 row-start-1", copied && "invisible")}>
          {t("copy")}
        </span>
        <span className={cn("col-start-1 row-start-1", !copied && "invisible")}>
          {t("copied")}
        </span>
      </span>
    </Button>
  );
}

// --- Stop sharing ------------------------------------------------------------------------

function stayInDialog(): HTMLElement | true {
  const dialog = document.querySelector<HTMLElement>(
    "[data-slot=dialog-content]",
  );
  if (!dialog || window.matchMedia("(pointer: coarse)").matches) {
    return dialog ?? true;
  }
  return dialog.querySelector<HTMLElement>("input[aria-label]") ?? dialog;
}

function StopSharing({
  pending,
  onConfirm,
}: {
  pending: boolean;
  onConfirm: () => void;
}) {
  const t = useTranslations("sharing.stop");
  const [asking, setAsking] = useState(false);
  const button = useRef<HTMLButtonElement>(null);
  const confirmed = useRef(false);
  return (
    <>
      <Button
        ref={button}
        variant="ghost"
        disabled={pending}
        aria-busy={pending || undefined}
        onClick={() => setAsking(true)}
        className="-ms-3 text-muted-foreground hover:text-danger-soft-foreground"
      >
        <span className={cn(pending && "invisible")}>{t("button")}</span>
        {pending ? (
          <Spinner size="sm" className="absolute inset-0 m-auto" />
        ) : null}
      </Button>
      <AlertDialog
        open={asking}
        onOpenChange={(open) => {
          if (open) {
            confirmed.current = false;
          }
          setAsking(open);
        }}
      >
        <AlertDialogContent
          className="sm:max-w-100"
          // Confirmed, this button goes away with the share: focus moves
          // to the address field, which stays (to the dialog itself on
          // touch screens, so no keyboard pops up).
          finalFocus={() =>
            confirmed.current ? stayInDialog() : button.current
          }
        >
          <AlertDialogHeader>
            <AlertDialogMedia status="danger" />
            <AlertDialogTitle>{t("confirmTitle")}</AlertDialogTitle>
          </AlertDialogHeader>
          <AlertDialogBody>
            <p className="text-pretty">{t("confirmBody")}</p>
          </AlertDialogBody>
          <AlertDialogFooter>
            <AlertDialogCancel>{t("cancel")}</AlertDialogCancel>
            <AlertDialogCancel
              variant="destructive"
              onClick={() => {
                confirmed.current = true;
                onConfirm();
              }}
            >
              {t("confirm")}
            </AlertDialogCancel>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </>
  );
}

// --- Loading and error -------------------------------------------------------------------

/** The loaded content's shape: not shared, or shared with people and a link. */
function ShareDialogSkeleton({ shared }: { shared: boolean }) {
  const t = useTranslations("sharing.dialog");
  return (
    <div className="flex flex-col gap-4" aria-busy="true">
      <span className="sr-only">{t("loading")}</span>
      <div className="flex gap-2" aria-hidden="true">
        <Skeleton className="h-10 flex-1 rounded-(--field-radius)" />
        <Skeleton className="h-10 w-18 rounded-3xl" />
      </div>
      {shared ? (
        <div className="flex flex-col" aria-hidden="true">
          {["w-48", "w-36"].map((width) => (
            <div key={width} className="flex h-10 items-center">
              <Skeleton className={cn("h-3.5", width)} />
            </div>
          ))}
        </div>
      ) : null}
      <Skeleton
        className="h-9 w-full rounded-(--field-radius)"
        aria-hidden="true"
      />
      {shared ? (
        <div
          className="flex items-center justify-between pt-1"
          aria-hidden="true"
        >
          <Skeleton className="h-4 w-24" />
          <Skeleton className="h-10 w-30 rounded-3xl md:h-9" />
        </div>
      ) : null}
    </div>
  );
}

// --- The dialog's content ------------------------------------------------------------------

export function ShareDialogContent({
  load,
  pending = IDLE,
  status = null,
  inviteError = null,
  onInvite,
  onRemove,
  onSetPublic,
  onUpdateSnapshot,
  onStopSharing,
  onRetry,
  initialChips,
  initialCopyFailed = false,
  focusOnLoad = false,
}: ShareDialogContentProps) {
  const t = useTranslations("sharing.dialog");
  const statusRef = useRef<HTMLParagraphElement>(null);
  const failure = status?.tone === "error" ? status.text : null;
  const share = load.status === "ready" ? load.share : null;
  const link = useCopyLink(share?.url ?? "", initialCopyFailed);
  useEffect(() => {
    // On a phone the line can sit below the fold: bring a failure into view.
    if (failure) {
      statusRef.current?.scrollIntoView({ block: "nearest" });
    }
  }, [failure]);
  if (load.status === "loading") {
    return <ShareDialogSkeleton shared={load.shared} />;
  }
  if (load.status === "error") {
    return (
      <div
        role="alert"
        className="flex flex-col items-center gap-3 py-6 text-center"
      >
        <p className="text-sm text-pretty text-muted-foreground">
          {t("loadFailed")}
        </p>
        <Button variant="tertiary" size="sm" onClick={onRetry}>
          {t("retry")}
        </Button>
      </div>
    );
  }
  return (
    <div className="flex flex-col gap-4">
      <InviteForm
        recipients={share?.recipients.map((recipient) => recipient.email) ?? []}
        pending={pending.invite}
        serverError={inviteError}
        onInvite={onInvite}
        initialChips={initialChips}
        focusOnLoad={focusOnLoad}
      />
      {share ? (
        <People share={share} removing={pending.removing} onRemove={onRemove} />
      ) : null}
      <Access
        isPublic={pending.publicTarget ?? share?.isPublic ?? false}
        pending={pending.access}
        onSetPublic={onSetPublic}
      />
      {share?.outdated ? (
        <Outdated updating={pending.update} onUpdate={onUpdateSnapshot} />
      ) : null}
      {share && link.failed ? <CopyFallback url={share.url} /> : null}
      <p
        ref={statusRef}
        data-slot="share-status"
        data-tone={status?.tone}
        aria-live="polite"
        className={cn(
          "text-sm text-pretty empty:hidden",
          status?.tone === "error" ? "text-danger-soft-foreground" : "sr-only",
        )}
      >
        {status?.text}
      </p>
      {share ? (
        <div className="flex items-center justify-between gap-2 pt-1">
          <StopSharing pending={pending.stop} onConfirm={onStopSharing} />
          <CopyLinkButton copied={link.copied} onCopy={link.copy} />
        </div>
      ) : null}
    </div>
  );
}

/** The share dialog: the chat's title over `ShareDialogContent`. */
export function ShareDialogView({
  open,
  onOpenChange,
  title,
  finalFocus,
  ...content
}: ShareDialogContentProps & {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  title: string | null;
  /** Where focus goes on close (the row's menu button). */
  finalFocus?: () => HTMLElement | null;
}) {
  const t = useTranslations("sharing");
  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent
        finalFocus={finalFocus ?? true}
        // Its height changes with chips and people: from `sm` it hangs from
        // the top, so the title and the field never move.
        className="sm:[--dialog-bottom:auto] sm:[--dialog-top:max(2.5rem,calc(50dvh-16rem))] sm:[--dialog-translate-y:0]"
      >
        <DialogHeader className="pe-8">
          {/* Only the chat's name is clipped: the words around it stay. */}
          <DialogTitle className="flex min-w-0 whitespace-pre">
            {t.rich("dialog.title", {
              title: title ?? t("untitled"),
              name: (chunks) => (
                <span className="min-w-0 truncate">{chunks}</span>
              ),
            })}
          </DialogTitle>
        </DialogHeader>
        <div className="-mx-[3px] min-h-0 flex-1 overflow-y-auto overscroll-contain p-[3px] scrollbar-thin">
          <ShareDialogContent {...content} focusOnLoad />
        </div>
      </DialogContent>
    </Dialog>
  );
}
