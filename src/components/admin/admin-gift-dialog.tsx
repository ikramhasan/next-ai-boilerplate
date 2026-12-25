"use client";

import { DownloadIcon, GiftIcon } from "lucide-react";
import { useTranslations } from "next-intl";
import { type FormEvent, useId, useState } from "react";
import { CopyField } from "@/components/copy-field";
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
import { ToggleGroup, ToggleGroupItem } from "@/components/ui/toggle-group";
import {
  CREDIT_VALUE_NANO_USD,
  MICRO_CREDITS_PER_CREDIT,
} from "@/lib/ai/limits";
import { formatGiftCode, giftPath } from "@/lib/gifts/code";
import {
  MAX_GIFT_CODES,
  MAX_GIFT_CREDITS,
  MAX_GIFT_NAME_CHARS,
  MAX_GIFT_PEOPLE,
  MAX_GIFT_TOTAL_CREDITS,
} from "@/lib/gifts/limits";
import { toAsciiDigits } from "./admin-format";
import { type AdminFormat, useAdminFormat } from "./use-admin-format";
import type { SudoResult } from "./use-admin-sudo";

/*
 * Making a gift, then its codes: the one time they are shown, so that view
 * closes only with its button.
 */

type Kind = "shared" | "single";

export interface GiftInput {
  name: string;
  kind: Kind;
  credits: number;
  people: number;
  lastDay: string | null;
}

/** A whole number from 1 to `max` ("1,000" allowed), else null. */
function wholeNumber(text: string, max: number): number | null {
  const typed = toAsciiDigits(text).trim().replaceAll(",", "");
  const value = /^\d{1,7}$/.test(typed) ? Number(typed) : 0;
  return value >= 1 && value <= max ? value : null;
}

type GiftsT = ReturnType<typeof useTranslations<"admin.gifts">>;

/** What is wrong with the form, or null. */
function problemOf(
  t: GiftsT,
  format: AdminFormat,
  form: {
    name: string;
    credits: number | null;
    people: number | null;
    maxPeople: number;
  },
): string | null {
  if (form.name.trim() === "") {
    return t("invalid.name");
  }
  if (form.credits === null) {
    return t("invalid.credits", { max: format.count(MAX_GIFT_CREDITS) });
  }
  if (form.people === null) {
    return t("invalid.people", { max: format.count(form.maxPeople) });
  }
  return form.credits * form.people > MAX_GIFT_TOTAL_CREDITS
    ? t("invalid.total", { max: format.count(MAX_GIFT_TOTAL_CREDITS) })
    : null;
}

export function AdminGiftDialog({
  open,
  onOpenChange,
  markupBps,
  onCreate,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  markupBps: number;
  onCreate: (input: GiftInput) => Promise<SudoResult<{ codes: string[] }>>;
}) {
  const [made, setMade] = useState<{ name: string; codes: string[] } | null>(
    null,
  );
  const [pending, setPending] = useState(false);
  // Each opening starts afresh; what is shown stays while it closes.
  const [wasOpen, setWasOpen] = useState(open);
  if (open !== wasOpen) {
    setWasOpen(open);
    if (open) {
      setMade(null);
    }
  }
  return (
    <Dialog
      open={open}
      onOpenChange={(next) => {
        if (!(pending || made)) {
          onOpenChange(next);
        }
      }}
    >
      <DialogContent showCloseButton={!made} className="sm:max-w-[460px]">
        {made ? (
          <MadeCodes {...made} onDone={() => onOpenChange(false)} />
        ) : (
          <GiftForm
            markupBps={markupBps}
            pending={pending}
            onCancel={() => onOpenChange(false)}
            onSubmit={async (input) => {
              setPending(true);
              const result = await onCreate(input).catch(() => null);
              setPending(false);
              if (result?.ok) {
                setMade({ name: input.name, codes: result.data.codes });
              }
              return result;
            }}
          />
        )}
      </DialogContent>
    </Dialog>
  );
}

function GiftForm({
  markupBps,
  pending,
  onCancel,
  onSubmit,
}: {
  markupBps: number;
  pending: boolean;
  onCancel: () => void;
  onSubmit: (
    input: GiftInput,
  ) => Promise<SudoResult<{ codes: string[] }> | null>;
}) {
  const t = useTranslations("admin.gifts");
  const tCommon = useTranslations("common.actions");
  const tErrors = useTranslations("errors");
  const format = useAdminFormat();
  const id = useId();
  const [name, setName] = useState("");
  const [kind, setKind] = useState<Kind>("shared");
  const [creditsText, setCreditsText] = useState("");
  const [peopleText, setPeopleText] = useState("");
  const [lastDay, setLastDay] = useState("");
  const [today] = useState(() => new Date().toISOString().slice(0, 10));
  const [error, setError] = useState<string | null>(null);

  const maxPeople = kind === "shared" ? MAX_GIFT_PEOPLE : MAX_GIFT_CODES;
  const credits = wholeNumber(creditsText, MAX_GIFT_CREDITS);
  const people = wholeNumber(peopleText, maxPeople);
  const total = credits !== null && people !== null ? credits * people : null;

  async function submit(event: FormEvent) {
    event.preventDefault();
    const problem = problemOf(t, format, { name, credits, people, maxPeople });
    setError(problem);
    if (problem || credits === null || people === null) {
      return;
    }
    const result = await onSubmit({
      name: name.trim(),
      kind,
      credits,
      people,
      lastDay: lastDay || null,
    });
    if (!result) {
      setError(tErrors("generic"));
    } else if (!(result.ok || "cancelled" in result)) {
      setError(result.error);
    }
  }

  const edited = (set: (value: string) => void) => (value: string) => {
    set(value);
    setError(null);
  };
  return (
    <form onSubmit={submit} className="contents" noValidate>
      <DialogHeader>
        <DialogIcon>
          <GiftIcon />
        </DialogIcon>
        <DialogTitle>{t("new")}</DialogTitle>
      </DialogHeader>
      <DialogBody className="flex flex-col gap-5">
        <Field>
          <FieldLabel htmlFor={`${id}-name`}>{t("form.name")}</FieldLabel>
          <Input
            id={`${id}-name`}
            autoComplete="off"
            autoFocus
            maxLength={MAX_GIFT_NAME_CHARS}
            placeholder={t("form.namePlaceholder")}
            value={name}
            onChange={(event) => edited(setName)(event.target.value)}
          />
        </Field>
        <ToggleGroup
          aria-label={t("form.kind")}
          value={[kind]}
          onValueChange={(values: unknown[]) => {
            const next = (["shared", "single"] as const).find((value) =>
              values.includes(value),
            );
            if (next) {
              setKind(next);
              setError(null);
            }
          }}
          spacing={1}
          variant="outline"
          className="w-full flex-wrap *:grow"
        >
          <ToggleGroupItem value="shared">{t("form.shared")}</ToggleGroupItem>
          <ToggleGroupItem value="single">{t("form.single")}</ToggleGroupItem>
        </ToggleGroup>
        <div className="grid gap-5 sm:grid-cols-2">
          <Field>
            <FieldLabel htmlFor={`${id}-credits`}>
              {t("form.credits")}
            </FieldLabel>
            <Input
              id={`${id}-credits`}
              inputMode="numeric"
              autoComplete="off"
              placeholder={format.count(500)}
              value={creditsText}
              onChange={(event) => edited(setCreditsText)(event.target.value)}
              className="tabular-nums"
            />
          </Field>
          <Field>
            <FieldLabel htmlFor={`${id}-people`}>
              {t(kind === "shared" ? "form.people" : "form.codes")}
            </FieldLabel>
            <Input
              id={`${id}-people`}
              inputMode="numeric"
              autoComplete="off"
              placeholder={format.count(100)}
              value={peopleText}
              onChange={(event) => edited(setPeopleText)(event.target.value)}
              className="tabular-nums"
            />
          </Field>
        </div>
        <Field>
          <FieldLabel htmlFor={`${id}-last-day`}>
            {t("form.lastDay")}
          </FieldLabel>
          <Input
            id={`${id}-last-day`}
            type="date"
            min={today}
            value={lastDay}
            onChange={(event) => edited(setLastDay)(event.target.value)}
            className="tabular-nums"
          />
        </Field>
        {error ? <FieldError>{error}</FieldError> : null}
        {!error && total !== null ? (
          <p
            aria-live="polite"
            data-testid="admin-gift-cost"
            className="text-pretty text-foreground text-sm"
          >
            {t("form.cost", {
              credits: format.credits(total * MICRO_CREDITS_PER_CREDIT),
              // What that much use costs us once the markup is off.
              cost: format.cost(
                Math.round(
                  (total * CREDIT_VALUE_NANO_USD * 10_000) /
                    (10_000 + markupBps),
                ),
              ),
            })}
          </p>
        ) : null}
      </DialogBody>
      <DialogFooter>
        <Button
          type="button"
          variant="tertiary"
          disabled={pending}
          onClick={onCancel}
        >
          {tCommon("cancel")}
        </Button>
        <Button type="submit" disabled={pending}>
          {pending ? <Spinner /> : null}
          {t("form.create")}
        </Button>
      </DialogFooter>
    </form>
  );
}

function MadeCodes({
  name,
  codes,
  onDone,
}: {
  name: string;
  codes: string[];
  onDone: () => void;
}) {
  const t = useTranslations("admin.gifts.made");
  const tCommon = useTranslations("common.actions");
  const [copied, setCopied] = useState(false);
  // Only ever rendered after an action answered, in the browser.
  const rows = codes.map((code) => ({
    code: formatGiftCode(code),
    url: `${window.location.origin}${giftPath(code)}`,
  }));
  const [only] = rows;
  return (
    <>
      <DialogHeader>
        <DialogIcon>
          <GiftIcon />
        </DialogIcon>
        <DialogTitle>{t("title", { count: codes.length })}</DialogTitle>
        <DialogDescription>
          {t("once", { count: codes.length })}
        </DialogDescription>
      </DialogHeader>
      <DialogBody className="flex flex-col gap-5">
        {rows.length === 1 && only ? (
          <>
            <CopyField
              id="gift-made-link"
              label={t("link")}
              copyLabel={t("copyLink")}
              value={only.url}
              shown={only.url.replace(/^https?:\/\//, "")}
            />
            <CopyField
              id="gift-made-code"
              label={t("code")}
              copyLabel={t("copyCode")}
              value={only.code}
              shown={only.code}
            />
          </>
        ) : (
          <Textarea
            readOnly
            rows={8}
            aria-label={t("codes")}
            value={rows.map((row) => row.code).join("\n")}
            className="max-h-60 font-mono"
          />
        )}
      </DialogBody>
      <DialogFooter>
        {rows.length > 1 ? (
          <>
            <DownloadCodes name={name} rows={rows} />
            <Button
              type="button"
              variant="tertiary"
              onClick={() => {
                navigator.clipboard
                  ?.writeText(rows.map((row) => row.code).join("\n"))
                  .then(
                    () => setCopied(true),
                    () => setCopied(false),
                  );
              }}
            >
              {tCommon(copied ? "copied" : "copy")}
            </Button>
          </>
        ) : null}
        <Button type="button" onClick={onDone}>
          {tCommon("done")}
        </Button>
      </DialogFooter>
    </>
  );
}

/** The codes as a file: one row each, the code and its link. */
function DownloadCodes({
  name,
  rows,
}: {
  name: string;
  rows: readonly { code: string; url: string }[];
}) {
  const t = useTranslations("admin.gifts.made");
  return (
    <Button
      type="button"
      variant="tertiary"
      onClick={() => {
        const csv = [
          "code,link",
          ...rows.map(({ code, url }) => `${code},${url}`),
        ].join("\n");
        const url = URL.createObjectURL(
          new Blob([`${csv}\n`], { type: "text/csv" }),
        );
        const link = document.createElement("a");
        link.href = url;
        link.download = `${name.replace(/[^\p{L}\p{N}]+/gu, "-").replace(/^-|-$/g, "") || "codes"}.csv`;
        link.click();
        URL.revokeObjectURL(url);
      }}
    >
      <DownloadIcon aria-hidden />
      {t("download")}
    </Button>
  );
}
