"use client";

import { cn } from "cn";
import { CircleAlertIcon, XIcon } from "lucide-react";
import { useTranslations } from "next-intl";
import {
  type ClipboardEvent,
  type FormEvent,
  type KeyboardEvent,
  useEffect,
  useId,
  useRef,
  useState,
} from "react";
import { Button } from "@/components/ui/button";
import { Spinner } from "@/components/ui/spinner";
import {
  MAX_INVITES_PER_REQUEST,
  MAX_SHARE_RECIPIENTS,
} from "@/lib/sharing/limits";
import {
  addEmailChips,
  checkInvite,
  commitTyped,
  type EmailChip,
} from "./share-dialog-emails";

/*
 * The share dialog's invite row: an address field that turns typed and
 * pasted addresses into chips (Enter, comma, space or semicolon commits one,
 * Backspace removes the last, an invalid chip can be selected to edit it)
 * and "Invite" beside it. An address that already has access is not added.
 * A line under the field only when something has to be fixed: an invalid
 * address, a limit, or the server's refusal.
 */

const LIMITS = {
  perRequest: MAX_INVITES_PER_REQUEST,
  maxRecipients: MAX_SHARE_RECIPIENTS,
};

function Chip({
  chip,
  disabled,
  onRemove,
  onEdit,
}: {
  chip: EmailChip;
  disabled: boolean;
  onRemove: () => void;
  onEdit: () => void;
}) {
  const t = useTranslations("sharing.invite");
  const invalid = chip.status === "invalid";
  return (
    <span
      data-slot="email-chip"
      data-status={chip.status}
      className={cn(
        "flex h-7 max-w-full min-w-0 items-center gap-1 rounded-xl ps-2.5 pe-1 text-sm",
        invalid
          ? "bg-danger-soft text-danger-soft-foreground"
          : "bg-default text-default-foreground",
      )}
    >
      {invalid ? (
        <>
          <CircleAlertIcon className="size-3.5 shrink-0" aria-hidden="true" />
          <button
            type="button"
            disabled={disabled}
            onClick={onEdit}
            aria-label={t("editChip", { email: chip.email })}
            className="min-w-0 truncate rounded-md outline-none focus-visible:focus-ring"
          >
            {chip.email}
          </button>
        </>
      ) : (
        <span className="min-w-0 truncate">{chip.email}</span>
      )}
      <button
        type="button"
        disabled={disabled}
        aria-label={t("removeChip", { email: chip.email })}
        onClick={onRemove}
        className="relative flex size-5 shrink-0 items-center justify-center rounded-lg outline-none [transition:background-color_100ms_var(--ease-out)] after:absolute after:-inset-1 hover:bg-default-hover focus-visible:focus-ring disabled:status-disabled"
      >
        <XIcon className="size-3.5" aria-hidden="true" />
      </button>
    </span>
  );
}

export function InviteForm({
  recipients,
  pending,
  serverError,
  onInvite,
  initialChips = [],
  focusOnLoad = false,
}: {
  recipients: readonly string[];
  pending: boolean;
  /** The server's refusal of the last invitation, in words. */
  serverError: string | null;
  onInvite: (emails: string[]) => Promise<boolean>;
  initialChips?: EmailChip[];
  /** Take the focus from the dialog when it appears (not on touch screens). */
  focusOnLoad?: boolean;
}) {
  const t = useTranslations("sharing.invite");
  const id = useId();
  const inputRef = useRef<HTMLInputElement>(null);
  const [chips, setChips] = useState<EmailChip[]>(initialChips);
  const [text, setText] = useState("");
  const invited = new Set(recipients);

  useEffect(() => {
    // The dialog opens on its skeleton and focuses its close button; the
    // field is where one starts. Only if the focus has not moved on since.
    const active = document.activeElement;
    if (
      focusOnLoad &&
      !window.matchMedia("(pointer: coarse)").matches &&
      (active === null ||
        active === document.body ||
        active.matches("[data-slot=dialog-content], [data-slot=dialog-close]"))
    ) {
      inputRef.current?.focus();
    }
  }, [focusOnLoad]);

  function add(raw: string) {
    setChips((current) => addEmailChips(current, raw, invited));
  }

  async function submit(event?: FormEvent) {
    event?.preventDefault();
    if (pending) {
      return;
    }
    const all = addEmailChips(chips, text, invited);
    setChips(all);
    setText("");
    const check = checkInvite(all, recipients.length, LIMITS);
    if (!check.ok) {
      // The line under the field already says what to fix.
      inputRef.current?.focus();
      return;
    }
    if (await onInvite(check.emails)) {
      // Only what was sent: chips added while it was in flight stay.
      setChips((current) =>
        current.filter((chip) => !check.emails.includes(chip.email)),
      );
    }
  }

  function onKeyDown(event: KeyboardEvent<HTMLInputElement>) {
    if (event.nativeEvent.isComposing) {
      return;
    }
    if (event.key === "Enter") {
      event.preventDefault();
      if (text.trim().length === 0) {
        submit();
        return;
      }
      add(text);
      setText("");
      return;
    }
    if (event.key === "Backspace" && text.length === 0 && chips.length > 0) {
      event.preventDefault();
      setChips(chips.slice(0, -1));
    }
  }

  function onPaste(event: ClipboardEvent<HTMLInputElement>) {
    const pasted = event.clipboardData.getData("text");
    if (!/[\s,;<]/.test(pasted.trim())) {
      return; // One address: let it land in the field.
    }
    event.preventDefault();
    add(`${text} ${pasted}`);
    setText("");
  }

  function drop(chip: EmailChip, edit: boolean) {
    setChips(chips.filter((other) => other !== chip));
    if (edit) {
      setText(chip.email);
    }
    inputRef.current?.focus();
  }

  // What must be fixed, checked live on the chips (the typed text is not an
  // address until it is committed); else the server's refusal.
  const check = checkInvite(chips, recipients.length, LIMITS);
  const problem = check.ok ? null : check.error;
  const message = problem ? t(`checks.${problem.key}`, problem.values) : null;
  const shown = message ?? serverError;
  const empty = chips.length === 0 && text.trim().length === 0;

  return (
    <form onSubmit={submit} className="flex flex-col gap-2">
      <div className="flex items-start gap-2">
        {/* A click on the field's padding focuses its input (`htmlFor`). */}
        <label
          htmlFor={`${id}-input`}
          data-invalid={message ? true : undefined}
          className="flex max-h-34 min-h-10 min-w-0 flex-1 cursor-text flex-wrap items-center gap-1.5 overflow-y-auto overscroll-contain rounded-(--field-radius) bg-field p-1.5 shadow-field scrollbar-thin [transition:box-shadow_150ms_var(--ease-out)] focus-within:focus-field-ring data-invalid:outline-1 data-invalid:outline-danger data-invalid:outline-solid"
        >
          {chips.map((chip) => (
            <Chip
              key={chip.email}
              chip={chip}
              disabled={pending}
              onRemove={() => drop(chip, false)}
              onEdit={() => drop(chip, true)}
            />
          ))}
          <input
            ref={inputRef}
            id={`${id}-input`}
            type="text"
            inputMode="email"
            autoComplete="off"
            autoCapitalize="off"
            autoCorrect="off"
            spellCheck={false}
            enterKeyHint="send"
            aria-describedby={`${id}-message`}
            aria-invalid={message ? true : undefined}
            aria-label={t("inputLabel")}
            placeholder={chips.length === 0 ? t("placeholder") : undefined}
            value={text}
            onChange={(event) => {
              const { done, rest } = commitTyped(event.target.value);
              if (done.trim()) {
                add(done);
              }
              setText(rest);
            }}
            onKeyDown={onKeyDown}
            onPaste={onPaste}
            onBlur={() => {
              if (text.trim()) {
                add(text);
                setText("");
              }
            }}
            className="h-7 min-w-20 flex-1 bg-transparent px-1.5 text-base text-field-foreground outline-none placeholder:text-field-placeholder sm:text-sm"
          />
        </label>
        <Button
          type="submit"
          disabled={empty || pending}
          aria-busy={pending || undefined}
          className="h-10 shrink-0 md:h-10"
          // Keep the focus in the field: its blur would turn the typed
          // address into a chip, which can wrap the field before the click
          // lands. Submitting commits the typed address itself.
          onMouseDown={(event) => event.preventDefault()}
        >
          {/* The label keeps its width while the spinner stands in for it. */}
          <span className={cn(pending && "invisible")}>{t("send")}</span>
          {pending ? (
            <Spinner size="sm" className="absolute inset-0 m-auto" />
          ) : null}
        </Button>
      </div>
      <p
        id={`${id}-message`}
        aria-live="polite"
        className="text-sm text-pretty text-danger-soft-foreground empty:hidden"
      >
        {shown}
      </p>
    </form>
  );
}
