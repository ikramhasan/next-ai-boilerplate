"use client";

import { FlagIcon } from "lucide-react";
import { useTranslations } from "next-intl";
import { type FormEvent, type ReactNode, useId, useState } from "react";
import { useCaptcha } from "@/components/auth/turnstile";
import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogBody,
  DialogContent,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import {
  Field,
  FieldError,
  FieldLabel,
  FieldLegend,
  FieldSet,
} from "@/components/ui/field";
import { RadioGroup, RadioGroupItem } from "@/components/ui/radio-group";
import { Spinner } from "@/components/ui/spinner";
import { Textarea } from "@/components/ui/textarea";
import {
  MAX_REPORT_NOTE_CHARS,
  SHARE_REPORT_REASONS,
  type ShareReportReason,
} from "@/lib/sharing/limits";

/*
 * "Report" on a public link's page: why, a few words if the reader likes,
 * the human check, sent. Whoever reads the page may use it, signed out
 * included; nothing here or in the answer names them.
 */

export interface ShareReportInput {
  reason: ShareReportReason;
  note: string;
}

/** Null when it was sent, else what to tell the reader. */
export type SendShareReport = (
  input: ShareReportInput,
) => Promise<string | null>;

function ReportForm({
  captcha,
  onSend,
  onSent,
}: {
  captcha: ReactNode;
  onSend: SendShareReport;
  onSent: () => void;
}) {
  const t = useTranslations("sharing.report");
  const id = useId();
  const [reason, setReason] = useState<ShareReportReason | null>(null);
  const [note, setNote] = useState("");
  const [pending, setPending] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function submit(event: FormEvent) {
    event.preventDefault();
    if (!reason) {
      setError(t("errors.reason"));
      return;
    }
    setPending(true);
    setError(null);
    const failure = await onSend({ reason, note });
    setPending(false);
    if (failure === null) {
      onSent();
    } else {
      setError(failure);
    }
  }

  return (
    <form onSubmit={submit} className="contents" noValidate>
      <DialogHeader>
        <DialogTitle>{t("title")}</DialogTitle>
      </DialogHeader>
      <DialogBody className="flex flex-col gap-5">
        <FieldSet>
          <FieldLegend variant="label" className="data-[variant=label]:mb-3">
            {t("reason")}
          </FieldLegend>
          <RadioGroup
            variant="secondary"
            value={reason}
            onValueChange={(value) => {
              setReason(value as ShareReportReason);
              setError(null);
            }}
          >
            {SHARE_REPORT_REASONS.map((value) => (
              <Field key={value} orientation="horizontal">
                <RadioGroupItem id={`${id}-${value}`} value={value} />
                <FieldLabel htmlFor={`${id}-${value}`} className="font-normal">
                  {t(`reasons.${value}`)}
                </FieldLabel>
              </Field>
            ))}
          </RadioGroup>
        </FieldSet>
        <Field>
          <FieldLabel htmlFor={`${id}-note`}>{t("note")}</FieldLabel>
          <Textarea
            id={`${id}-note`}
            value={note}
            maxLength={MAX_REPORT_NOTE_CHARS}
            onChange={(event) => setNote(event.target.value)}
          />
        </Field>
        {captcha}
        {error ? <FieldError>{error}</FieldError> : null}
      </DialogBody>
      <DialogFooter>
        <Button type="submit" disabled={pending}>
          {pending ? <Spinner /> : null}
          {t("submit")}
        </Button>
      </DialogFooter>
    </form>
  );
}

function ReportSent({ onClose }: { onClose: () => void }) {
  const t = useTranslations("sharing.report");
  return (
    <>
      <DialogHeader>
        <DialogTitle>{t("doneTitle")}</DialogTitle>
      </DialogHeader>
      <DialogBody>
        <p role="status">{t("doneBody")}</p>
      </DialogBody>
      <DialogFooter>
        <Button autoFocus onClick={onClose}>
          {t("close")}
        </Button>
      </DialogFooter>
    </>
  );
}

/** The dialog's content, without the dialog or the network (stories too). */
export function ReportShareContent({
  captcha,
  onSend,
  onClose,
}: {
  captcha: ReactNode;
  onSend: SendShareReport;
  onClose: () => void;
}) {
  const [sent, setSent] = useState(false);
  return sent ? (
    <ReportSent onClose={onClose} />
  ) : (
    <ReportForm
      captcha={captcha}
      onSend={onSend}
      onSent={() => setSent(true)}
    />
  );
}

/** Mounted while the dialog is open, so the human check loads only then. */
function ConnectedReport({
  shareId,
  onClose,
}: {
  shareId: string;
  onClose: () => void;
}) {
  const t = useTranslations("sharing.report.errors");
  const tAuth = useTranslations("auth");
  const captcha = useCaptcha();

  async function send({ reason, note }: ShareReportInput) {
    if (!captcha.token) {
      return tAuth("errors.captchaMissing");
    }
    let response: Response;
    try {
      response = await fetch(`/api/share/${shareId}/report`, {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ reason, note, captcha: captcha.token }),
      });
    } catch {
      return tAuth("common.networkError");
    } finally {
      captcha.reset();
    }
    if (response.ok) {
      return null;
    }
    const body = (await response.json().catch(() => null)) as {
      error?: string;
    } | null;
    switch (body?.error) {
      case "captcha_failed":
        return tAuth("errors.captchaFailed");
      case "rate_limited":
        return t("rateLimited");
      case "not_found":
        return t("gone");
      default:
        return tAuth("common.genericError");
    }
  }

  return (
    <ReportShareContent
      captcha={captcha.widget}
      onSend={send}
      onClose={onClose}
    />
  );
}

export function ReportShare({ shareId }: { shareId: string }) {
  const t = useTranslations("sharing.report");
  const [open, setOpen] = useState(false);
  return (
    <>
      <Button
        variant="ghost"
        size="sm"
        onClick={() => setOpen(true)}
        className="-me-2 shrink-0 text-muted-foreground"
      >
        <FlagIcon />
        {t("open")}
      </Button>
      <Dialog open={open} onOpenChange={setOpen}>
        <DialogContent className="sm:max-w-[420px]">
          <ConnectedReport shareId={shareId} onClose={() => setOpen(false)} />
        </DialogContent>
      </Dialog>
    </>
  );
}
