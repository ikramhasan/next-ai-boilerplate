"use client";

import { MegaphoneIcon, MegaphoneOffIcon } from "lucide-react";
import { useRouter } from "next/navigation";
import { useLocale, useTranslations } from "next-intl";
import { type FormEvent, useId, useState } from "react";
import { AnnouncementBar } from "@/components/app-shell/announcement-bar";
import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogBody,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogIcon,
  DialogTitle,
} from "@/components/ui/dialog";
import { Field, FieldError, FieldLabel } from "@/components/ui/field";
import { Input } from "@/components/ui/input";
import { Spinner } from "@/components/ui/spinner";
import { Textarea } from "@/components/ui/textarea";
import { toast } from "@/components/ui/toast";
import { ToggleGroup, ToggleGroupItem } from "@/components/ui/toggle-group";
import {
  DEFAULT_LOCALE,
  LOCALE_NAMES,
  LOCALES,
  type Locale,
} from "@/i18n/config";
import { endAnnouncement, publishAnnouncement } from "@/lib/admin/actions";
import {
  ANNOUNCEMENT_TONES,
  type AnnouncementMessages,
  type AnnouncementTone,
  announcementText,
  MAX_ANNOUNCEMENT_CHARS,
  MAX_ANNOUNCEMENT_LINK_CHARS,
} from "@/lib/announcements/types";
import type { ActionResult } from "@/lib/auth/action";
import { type ConfirmPassword, useAdminSudo } from "./use-admin-sudo";

/*
 * The announcement on the settings page: the live one exactly as users
 * see it (in the admin's language) with "End", or one line saying there is
 * none; "New announcement" opens the form (style, the line per language,
 * an optional link). Both changes confirm in a sentence, ask for the
 * password if the server wants it, toast and refresh.
 */

export interface AdminAnnouncementHandlers {
  publishAnnouncement: typeof publishAnnouncement;
  endAnnouncement: typeof endAnnouncement;
  confirmPassword?: ConfirmPassword;
}

const SERVER_ACTIONS: AdminAnnouncementHandlers = {
  publishAnnouncement,
  endAnnouncement,
};

export interface AdminAnnouncementLive {
  messages: AnnouncementMessages;
  linkUrl: string | null;
  tone: AnnouncementTone;
}

export function AdminAnnouncement({
  live,
  adminEmail,
  handlers = SERVER_ACTIONS,
  defaultOpen = false,
}: {
  live: AdminAnnouncementLive | null;
  adminEmail?: string;
  handlers?: AdminAnnouncementHandlers;
  /** Stories: start with the form open. */
  defaultOpen?: boolean;
}) {
  const t = useTranslations("admin.announcement");
  const locale = useLocale();
  const router = useRouter();
  const [open, setOpen] = useState<"publish" | "end" | null>(
    defaultOpen ? "publish" : null,
  );
  const { runSudo, dialog } = useAdminSudo({
    email: adminEmail,
    confirm: handlers.confirmPassword,
  });

  /** Run a change: sudo, toast, refresh. The error, if any, for the form. */
  async function perform<T>(
    action: () => Promise<ActionResult<T>>,
    done: string,
  ): Promise<string | null> {
    const result = await runSudo(action);
    if (result.ok) {
      toast.add({ title: done, type: "success" });
      setOpen(null);
      router.refresh();
      return null;
    }
    return "cancelled" in result ? null : result.error;
  }

  return (
    <>
      <div className="flex flex-col gap-3 rounded-3xl bg-surface p-4 shadow-surface sm:p-5">
        {live ? (
          <AnnouncementBar
            text={announcementText(live.messages, locale)}
            linkUrl={live.linkUrl}
            tone={live.tone}
          />
        ) : (
          <p className="text-muted-foreground text-sm">{t("none")}</p>
        )}
        <div className="flex flex-wrap gap-2">
          <Button size="sm" onClick={() => setOpen("publish")}>
            <MegaphoneIcon />
            {t("new")}
          </Button>
          {live ? (
            <Button size="sm" variant="tertiary" onClick={() => setOpen("end")}>
              {t("end")}
            </Button>
          ) : null}
        </div>
      </div>
      <PublishDialog
        open={open === "publish"}
        onOpenChange={(next) => setOpen(next ? "publish" : null)}
        replaces={live !== null}
        onPublish={(input) =>
          perform(
            () => handlers.publishAnnouncement(input),
            t("publishDialog.done"),
          )
        }
      />
      <EndDialog
        open={open === "end"}
        onOpenChange={(next) => setOpen(next ? "end" : null)}
        onEnd={() =>
          perform(() => handlers.endAnnouncement({}), t("endDialog.done"))
        }
      />
      {dialog}
    </>
  );
}

interface PublishInput {
  messages: Partial<Record<Locale, string>>;
  linkUrl: string;
  tone: AnnouncementTone;
}

function emptyMessages(): Record<Locale, string> {
  return Object.fromEntries(LOCALES.map((locale) => [locale, ""])) as Record<
    Locale,
    string
  >;
}

function PublishDialog({
  open,
  onOpenChange,
  replaces,
  onPublish,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  replaces: boolean;
  onPublish: (input: PublishInput) => Promise<string | null>;
}) {
  const t = useTranslations("admin.announcement");
  const tCommon = useTranslations("common");
  const id = useId();
  const [tone, setTone] = useState<AnnouncementTone>("info");
  const [messages, setMessages] = useState(emptyMessages);
  const [linkUrl, setLinkUrl] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [pending, setPending] = useState(false);
  const [wasOpen, setWasOpen] = useState(open);
  // A fresh form each time it opens.
  if (open !== wasOpen) {
    setWasOpen(open);
    if (open) {
      setTone("info");
      setMessages(emptyMessages());
      setLinkUrl("");
      setError(null);
    }
  }

  async function submit(event: FormEvent) {
    event.preventDefault();
    setPending(true);
    setError(null);
    const failed = await onPublish({ messages, linkUrl, tone });
    setError(failed);
    setPending(false);
  }

  return (
    <Dialog
      open={open}
      onOpenChange={(next) => {
        if (!pending) {
          onOpenChange(next);
        }
      }}
    >
      <DialogContent className="sm:max-w-[480px]">
        <form className="contents" noValidate onSubmit={submit}>
          <DialogHeader>
            <DialogIcon>
              <MegaphoneIcon />
            </DialogIcon>
            <DialogTitle>{t("publishDialog.title")}</DialogTitle>
            <DialogDescription>
              {replaces
                ? t("publishDialog.bodyReplaces")
                : t("publishDialog.body")}
            </DialogDescription>
          </DialogHeader>
          <DialogBody className="flex flex-col gap-4">
            <ToggleGroup
              aria-label={t("toneLabel")}
              size="sm"
              value={[tone]}
              onValueChange={(values: unknown[]) => {
                const next = ANNOUNCEMENT_TONES.find((value) =>
                  values.includes(value),
                );
                if (next) {
                  setTone(next);
                }
              }}
            >
              {ANNOUNCEMENT_TONES.map((value) => (
                <ToggleGroupItem key={value} value={value} className="px-3">
                  {t(`tones.${value}`)}
                </ToggleGroupItem>
              ))}
            </ToggleGroup>
            {LOCALES.map((locale) => (
              <Field key={locale}>
                <FieldLabel htmlFor={`${id}-${locale}`}>
                  {LOCALE_NAMES[locale]}
                  {locale === DEFAULT_LOCALE ? null : (
                    <span className="font-normal text-muted-foreground">
                      {t("optional")}
                    </span>
                  )}
                </FieldLabel>
                <Textarea
                  id={`${id}-${locale}`}
                  lang={locale}
                  rows={2}
                  maxLength={MAX_ANNOUNCEMENT_CHARS}
                  autoFocus={locale === DEFAULT_LOCALE}
                  value={messages[locale]}
                  onChange={(event) =>
                    setMessages((current) => ({
                      ...current,
                      [locale]: event.target.value,
                    }))
                  }
                  className="min-h-0 resize-none"
                />
              </Field>
            ))}
            <Field>
              <FieldLabel htmlFor={`${id}-link`}>
                {t("link")}
                <span className="font-normal text-muted-foreground">
                  {t("optional")}
                </span>
              </FieldLabel>
              <Input
                id={`${id}-link`}
                type="text"
                inputMode="url"
                autoComplete="off"
                spellCheck={false}
                maxLength={MAX_ANNOUNCEMENT_LINK_CHARS}
                placeholder={t("linkPlaceholder")}
                value={linkUrl}
                onChange={(event) => setLinkUrl(event.target.value)}
              />
            </Field>
            {error ? <FieldError>{error}</FieldError> : null}
          </DialogBody>
          <DialogFooter>
            <Button
              type="button"
              variant="tertiary"
              disabled={pending}
              onClick={() => onOpenChange(false)}
            >
              {tCommon("actions.cancel")}
            </Button>
            <Button
              type="submit"
              disabled={pending || messages[DEFAULT_LOCALE].trim() === ""}
            >
              {pending ? <Spinner /> : null}
              {t("publishDialog.confirm")}
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}

function EndDialog({
  open,
  onOpenChange,
  onEnd,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  onEnd: () => Promise<string | null>;
}) {
  const t = useTranslations("admin.announcement.endDialog");
  const tCommon = useTranslations("common");
  const [error, setError] = useState<string | null>(null);
  const [pending, setPending] = useState(false);

  async function submit(event: FormEvent) {
    event.preventDefault();
    setPending(true);
    setError(null);
    setError(await onEnd());
    setPending(false);
  }

  return (
    <Dialog
      open={open}
      onOpenChange={(next) => {
        if (!pending) {
          setError(null);
          onOpenChange(next);
        }
      }}
    >
      <DialogContent className="sm:max-w-[420px]">
        <form onSubmit={submit} className="contents">
          <DialogHeader>
            <DialogIcon className="bg-warning-soft text-warning-soft-foreground">
              <MegaphoneOffIcon />
            </DialogIcon>
            <DialogTitle>{t("title")}</DialogTitle>
          </DialogHeader>
          <DialogBody className="flex flex-col gap-3">
            <p className="text-pretty">{t("body")}</p>
            {error ? <FieldError>{error}</FieldError> : null}
          </DialogBody>
          <DialogFooter>
            <Button
              type="button"
              variant="tertiary"
              disabled={pending}
              onClick={() => onOpenChange(false)}
            >
              {tCommon("actions.cancel")}
            </Button>
            <Button type="submit" disabled={pending}>
              {pending ? <Spinner /> : null}
              {t("confirm")}
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}
