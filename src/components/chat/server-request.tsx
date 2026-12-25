"use client";

import { ArrowUpRightIcon, ServerIcon } from "lucide-react";
import { useTranslations } from "next-intl";
import { type ReactNode, useId, useState } from "react";
import { flushSync } from "react-dom";
import { Button, buttonVariants } from "@/components/ui/button";
import { Checkbox } from "@/components/ui/checkbox";
import {
  Field,
  FieldDescription,
  FieldError,
  FieldGroup,
  FieldLabel,
} from "@/components/ui/field";
import { Input } from "@/components/ui/input";
import { NativeSelect } from "@/components/ui/native-select";
import { Spinner } from "@/components/ui/spinner";
import type { WaitingCall } from "@/lib/mcp/calls";
import {
  type FieldValue,
  fieldAccepts,
  isBlank,
  type RequestField,
  type ServerRequest,
} from "@/lib/mcp/elicitation";
import { TrayHeader, TrayMark } from "./tray-parts";

/*
 * What a server asks the user in the middle of a call, in the composer's
 * tray: a form to fill in, or a page to open. It always says which server
 * asks, by the user's own name for it and its address, and can always be
 * declined. The server's words are only ever text; the one address that can
 * be opened is shown whole, its host marked, and opens only by a click.
 * The answer goes to the server, not to the assistant.
 */

type Draft = Record<string, FieldValue | undefined>;

/** What the inputs hold, as the protocol wants it. */
function draftValue(field: RequestField, draft: Draft): unknown {
  const value = draft[field.name];
  if (
    (field.type === "number" || field.type === "integer") &&
    typeof value === "string"
  ) {
    return value.trim() === "" ? undefined : Number(value);
  }
  if (field.type === "multi" && Array.isArray(value) && value.length === 0) {
    return field.required ? value : undefined;
  }
  return value;
}

function useProblem() {
  const t = useTranslations("chat.servers.invalid");
  return (field: RequestField, value: unknown): string | null => {
    if (isBlank(value)) {
      return field.required ? t("required") : null;
    }
    if (fieldAccepts(field, value)) {
      return null;
    }
    switch (field.type) {
      case "number":
      case "integer":
        return t("number");
      case "single":
      case "multi":
        return t("choices");
      default:
        return field.format
          ? t("format")
          : t("text", { min: field.min ?? 0, max: field.max ?? 0 });
    }
  };
}

const INPUT_TYPES = {
  email: "email",
  uri: "url",
  date: "date",
  "date-time": "text",
} as const;

interface FieldInputProps {
  field: RequestField;
  value: FieldValue | undefined;
  error: string | null;
  onChange: (value: FieldValue) => void;
}

function FieldName({ field }: { field: RequestField }) {
  const t = useTranslations("chat.servers");
  return (
    <>
      {field.label}
      {field.required || field.type === "boolean" ? null : (
        <span className="font-normal text-muted-foreground">
          {t("optional")}
        </span>
      )}
    </>
  );
}

function FieldNotes({
  field,
  error,
}: Pick<FieldInputProps, "field" | "error">) {
  return (
    <>
      {field.description ? (
        <FieldDescription>{field.description}</FieldDescription>
      ) : null}
      <FieldError>{error}</FieldError>
    </>
  );
}

function CheckLine({
  checked,
  onChecked,
  children,
}: {
  checked: boolean;
  onChecked: (checked: boolean) => void;
  children: ReactNode;
}) {
  const id = useId();
  return (
    <Field orientation="horizontal">
      <Checkbox
        id={id}
        checked={checked}
        onCheckedChange={(next) => onChecked(next === true)}
      />
      <FieldLabel htmlFor={id} className="font-normal">
        {children}
      </FieldLabel>
    </Field>
  );
}

function YesNoField({ field, value, error, onChange }: FieldInputProps) {
  return (
    <div className="flex min-w-0 flex-col gap-1">
      <CheckLine checked={value === true} onChecked={onChange}>
        <FieldName field={field} />
      </CheckLine>
      <FieldNotes field={field} error={error} />
    </div>
  );
}

function ChoicesField({ field, value, error, onChange }: FieldInputProps) {
  const picked = Array.isArray(value) ? value : [];
  return (
    <fieldset className="flex min-w-0 flex-col gap-2">
      <legend className="mb-1 flex gap-2 text-sm font-medium text-foreground">
        <FieldName field={field} />
      </legend>
      {(field.options ?? []).map((option) => (
        <CheckLine
          key={option.value}
          checked={picked.includes(option.value)}
          onChecked={(checked) =>
            onChange(
              checked
                ? [...picked, option.value]
                : picked.filter((entry) => entry !== option.value),
            )
          }
        >
          {option.label}
        </CheckLine>
      ))}
      <FieldNotes field={field} error={error} />
    </fieldset>
  );
}

function SelectField({ field, value, error, onChange }: FieldInputProps) {
  const t = useTranslations("chat.servers");
  const id = useId();
  return (
    <Field data-invalid={error ? true : undefined}>
      <FieldLabel htmlFor={id}>
        <FieldName field={field} />
      </FieldLabel>
      <NativeSelect
        id={id}
        value={typeof value === "string" ? value : ""}
        aria-invalid={error ? true : undefined}
        onChange={(event) => onChange(event.target.value)}
      >
        <option value="">{t("choose")}</option>
        {(field.options ?? []).map((option) => (
          <option key={option.value} value={option.value}>
            {option.label}
          </option>
        ))}
      </NativeSelect>
      <FieldNotes field={field} error={error} />
    </Field>
  );
}

function TextField({ field, value, error, onChange }: FieldInputProps) {
  const id = useId();
  const numeric = field.type === "number" || field.type === "integer";
  return (
    <Field data-invalid={error ? true : undefined}>
      <FieldLabel htmlFor={id}>
        <FieldName field={field} />
      </FieldLabel>
      <Input
        id={id}
        type={field.format ? INPUT_TYPES[field.format] : "text"}
        inputMode={numeric ? "decimal" : undefined}
        value={typeof value === "string" ? value : ""}
        aria-invalid={error ? true : undefined}
        autoComplete="off"
        onChange={(event) => onChange(event.target.value)}
      />
      <FieldNotes field={field} error={error} />
    </Field>
  );
}

const FIELD_INPUTS = {
  boolean: YesNoField,
  multi: ChoicesField,
  single: SelectField,
  text: TextField,
  number: TextField,
  integer: TextField,
} as const;

function RequestFieldInput(props: FieldInputProps) {
  const FieldInput = FIELD_INPUTS[props.field.type];
  return <FieldInput {...props} />;
}

type Answer = (
  action: "accept" | "decline",
  content?: Record<string, unknown>,
) => Promise<string | null>;

function RequestForm({
  id,
  fields,
  busy,
  onSend,
}: {
  /** The tray's "Send" belongs to it (`form`). */
  id: string;
  fields: readonly RequestField[];
  busy: boolean;
  onSend: (content: Record<string, unknown>) => void;
}) {
  const problemOf = useProblem();
  const [draft, setDraft] = useState<Draft>(() =>
    Object.fromEntries(
      fields.map((field) => [
        field.name,
        typeof field.initial === "number"
          ? String(field.initial)
          : field.initial,
      ]),
    ),
  );
  const [checked, setChecked] = useState(false);
  const values = fields.map((field) => ({
    field,
    value: draftValue(field, draft),
  }));
  return (
    <form
      id={id}
      noValidate
      className="flex min-w-0 flex-col gap-4"
      onSubmit={(event) => {
        event.preventDefault();
        const form = event.currentTarget;
        flushSync(() => setChecked(true));
        if (
          values.some(({ field, value }) => problemOf(field, value) !== null)
        ) {
          // It may be scrolled out of the tray.
          form.querySelector<HTMLElement>('[aria-invalid="true"]')?.focus();
        } else if (!busy) {
          onSend(
            Object.fromEntries(
              values.map(({ field, value }) => [field.name, value]),
            ),
          );
        }
      }}
    >
      {fields.length > 0 ? (
        <FieldGroup>
          {values.map(({ field, value }) => (
            <RequestFieldInput
              key={field.name}
              field={field}
              value={draft[field.name]}
              error={checked ? problemOf(field, value) : null}
              onChange={(next) =>
                setDraft((all) => ({ ...all, [field.name]: next }))
              }
            />
          ))}
        </FieldGroup>
      ) : null}
    </form>
  );
}

/** Letters that can pass for others (`xn--`, or not ASCII at all). */
const isUnusualHost = (host: string) =>
  /(?:^|\.)xn--/i.test(host) || /[^\x20-\x7e]/.test(host);

function RequestPage({
  url,
  busy,
  onDone,
}: {
  url: string;
  busy: boolean;
  onDone: () => void;
}) {
  const t = useTranslations("chat.servers");
  const [opened, setOpened] = useState(false);
  const { host } = new URL(url);
  const at = url.indexOf(host);
  return (
    <div className="flex min-w-0 flex-col gap-3">
      <p
        dir="ltr"
        data-slot="server-request-url"
        // A sign-in link in it would be a key.
        data-replay="hide"
        className="text-start text-sm break-all text-muted-foreground"
      >
        {url.slice(0, at)}
        <strong className="font-medium text-foreground">{host}</strong>
        {url.slice(at + host.length)}
      </p>
      {isUnusualHost(host) ? (
        <p className="text-xs text-pretty text-warning-soft-foreground">
          {t("unusualAddress")}
        </p>
      ) : null}
      <div className="flex items-center gap-2 self-end">
        <a
          href={url}
          target="_blank"
          rel="noopener noreferrer"
          className={buttonVariants({
            size: "sm",
            variant: opened ? "tertiary" : "default",
          })}
          onClick={() => setOpened(true)}
        >
          {t("open")}
          <ArrowUpRightIcon aria-hidden />
        </a>
        {opened ? (
          <Button
            size="sm"
            aria-disabled={busy || undefined}
            onClick={() => (busy ? undefined : onDone())}
          >
            {busy ? <Spinner size="sm" /> : null}
            {t("done")}
          </Button>
        ) : null}
      </div>
    </div>
  );
}

export function ServerRequestTray({
  server,
  request,
  onAnswer,
}: {
  server: WaitingCall["server"];
  request: ServerRequest;
  /** Resolves to an error in the viewer's language, or null when sent. */
  onAnswer: Answer;
}) {
  const t = useTranslations("chat.servers");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  function answer(...args: Parameters<Answer>) {
    setBusy(true);
    setError(null);
    onAnswer(...args)
      .then((problem) => {
        // Sent: it stays busy until the next look takes it away.
        if (problem) {
          setBusy(false);
          setError(problem);
        }
      })
      .catch(() => {
        setBusy(false);
        setError(t("failed"));
      });
  }

  const formId = useId();
  const title = t("asks", { server: server.name });
  return (
    <section
      data-slot="server-request"
      data-kind={request.kind}
      aria-label={title}
      className="flex min-w-0 flex-col"
    >
      <TrayHeader
        mark={
          <TrayMark>
            <ServerIcon />
          </TrayMark>
        }
        title={title}
        actions={
          <>
            <Button
              size="sm"
              variant="ghost"
              disabled={busy}
              onClick={() => answer("decline")}
            >
              {t("decline")}
            </Button>
            {request.kind === "form" ? (
              <Button
                type="submit"
                form={formId}
                size="sm"
                aria-disabled={busy || undefined}
              >
                {busy ? <Spinner size="sm" /> : null}
                {t("send")}
              </Button>
            ) : null}
          </>
        }
      />
      <div className="flex max-h-[50dvh] min-w-0 flex-col gap-3 overflow-y-auto px-3 pb-3 sm:ps-11">
        <p
          dir="ltr"
          className="truncate text-start text-sm text-muted-foreground"
        >
          {server.host}
        </p>
        {request.message ? (
          <p className="text-sm whitespace-pre-wrap text-pretty [overflow-wrap:anywhere] text-muted-foreground">
            {request.message}
          </p>
        ) : null}
        {request.kind === "form" ? (
          <RequestForm
            id={formId}
            fields={request.fields}
            busy={busy}
            onSend={(content) => answer("accept", content)}
          />
        ) : (
          <RequestPage
            url={request.url}
            busy={busy}
            onDone={() => answer("accept")}
          />
        )}
        <FieldError>{error}</FieldError>
      </div>
    </section>
  );
}
