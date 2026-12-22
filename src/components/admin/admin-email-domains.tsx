"use client";

import { AtSignIcon, XIcon } from "lucide-react";
import { useRouter } from "next/navigation";
import { useTranslations } from "next-intl";
import { type FormEvent, useId, useState } from "react";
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
import { Field, FieldError, FieldLabel } from "@/components/ui/field";
import { Input } from "@/components/ui/input";
import { Spinner } from "@/components/ui/spinner";
import { toast } from "@/components/ui/toast";
import { ToggleGroup, ToggleGroupItem } from "@/components/ui/toggle-group";
import { removeEmailDomainRule, setEmailDomainRule } from "@/lib/admin/actions";
import type { ActionResult } from "@/lib/auth/action";
import { normalizeEmailDomain } from "@/lib/auth/email-domain-name";
import { ConfirmDialog } from "./admin-user-actions";
import { type ConfirmPassword, useAdminSudo } from "./use-admin-sudo";

/*
 * The email domains an admin allowed or blocked, over the bundled list of
 * disposable ones. Adding one says what it does before it is saved; both
 * changes ask for the password if the server wants it, toast and refresh.
 */

const RULES = ["block", "allow"] as const;
type Rule = (typeof RULES)[number];

interface DomainRule {
  domain: string;
  rule: Rule;
}

export interface AdminEmailDomainsHandlers {
  setEmailDomainRule: typeof setEmailDomainRule;
  removeEmailDomainRule: typeof removeEmailDomainRule;
  confirmPassword?: ConfirmPassword;
}

const SERVER_ACTIONS: AdminEmailDomainsHandlers = {
  setEmailDomainRule,
  removeEmailDomainRule,
};

export function AdminEmailDomains({
  rules,
  adminEmail,
  handlers = SERVER_ACTIONS,
}: {
  rules: readonly DomainRule[];
  adminEmail?: string;
  handlers?: AdminEmailDomainsHandlers;
}) {
  const t = useTranslations("admin.emailDomains");
  const router = useRouter();
  const [adding, setAdding] = useState(false);
  const [removing, setRemoving] = useState(false);
  // Kept while the dialog closes, so its words do not vanish.
  const [target, setTarget] = useState("");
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
      setAdding(false);
      setRemoving(false);
      router.refresh();
      return null;
    }
    return "cancelled" in result ? null : result.error;
  }

  return (
    <>
      <div className="flex flex-col gap-3 rounded-3xl bg-surface p-4 shadow-surface sm:p-5">
        {rules.length === 0 ? (
          <p className="text-muted-foreground text-sm">{t("empty")}</p>
        ) : (
          <ul className="flex flex-col">
            {rules.map(({ domain, rule }) => (
              <li
                key={domain}
                className="flex items-center gap-3 border-separator border-b py-2 first:pt-0 last:border-b-0"
              >
                <span className="min-w-0 flex-1 text-sm [overflow-wrap:anywhere]">
                  {domain}
                </span>
                <Badge
                  variant="soft"
                  size="sm"
                  color={rule === "block" ? "danger" : "success"}
                >
                  {t(`states.${rule}`)}
                </Badge>
                <Button
                  size="icon-sm"
                  variant="ghost"
                  aria-label={t("remove", { domain })}
                  onClick={() => {
                    setTarget(domain);
                    setRemoving(true);
                  }}
                >
                  <XIcon />
                </Button>
              </li>
            ))}
          </ul>
        )}
        <Button
          size="sm"
          className="self-start"
          onClick={() => setAdding(true)}
        >
          {t("add")}
        </Button>
      </div>
      <AddDialog
        open={adding}
        onOpenChange={setAdding}
        onSave={(input) =>
          perform(
            () => handlers.setEmailDomainRule(input),
            t(`done.${input.rule}`, { domain: input.domain }),
          )
        }
      />
      <ConfirmDialog
        open={removing}
        onOpenChange={setRemoving}
        icon={<AtSignIcon />}
        title={t("confirmRemove.title", { domain: target })}
        confirmLabel={t("confirmRemove.confirm")}
        onConfirm={() =>
          perform(
            () => handlers.removeEmailDomainRule({ domain: target }),
            t("done.removed", { domain: target }),
          )
        }
      >
        {t("confirmRemove.body")}
      </ConfirmDialog>
      {dialog}
    </>
  );
}

function AddDialog({
  open,
  onOpenChange,
  onSave,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  onSave: (input: DomainRule) => Promise<string | null>;
}) {
  const t = useTranslations("admin.emailDomains");
  const tErrors = useTranslations("admin.errors");
  const tGeneric = useTranslations("errors");
  const tCommon = useTranslations("common");
  const id = useId();
  const [value, setValue] = useState("");
  const [rule, setRule] = useState<Rule>("block");
  const [error, setError] = useState<string | null>(null);
  const [pending, setPending] = useState(false);
  const [wasOpen, setWasOpen] = useState(open);
  // A fresh form each time it opens.
  if (open !== wasOpen) {
    setWasOpen(open);
    if (open) {
      setValue("");
      setRule("block");
      setError(null);
    }
  }
  const domain = normalizeEmailDomain(value);

  async function submit(event: FormEvent) {
    event.preventDefault();
    if (!domain) {
      setError(tErrors("domainInvalid"));
      return;
    }
    setPending(true);
    setError(null);
    try {
      setError(await onSave({ domain, rule }));
    } catch {
      setError(tGeneric("generic"));
    }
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
      <DialogContent className="sm:max-w-[420px]">
        <form className="contents" noValidate onSubmit={submit}>
          <DialogHeader>
            <DialogIcon>
              <AtSignIcon />
            </DialogIcon>
            <DialogTitle>{t("add")}</DialogTitle>
          </DialogHeader>
          <DialogBody className="flex flex-col gap-4">
            <ToggleGroup
              aria-label={t("rule")}
              size="sm"
              value={[rule]}
              onValueChange={(values: unknown[]) => {
                const next = RULES.find((item) => values.includes(item));
                if (next) {
                  setRule(next);
                }
              }}
            >
              {RULES.map((item) => (
                <ToggleGroupItem key={item} value={item} className="px-3">
                  {t(`rules.${item}`)}
                </ToggleGroupItem>
              ))}
            </ToggleGroup>
            <Field data-invalid={error ? true : undefined}>
              <FieldLabel htmlFor={`${id}-domain`}>{t("domain")}</FieldLabel>
              <Input
                id={`${id}-domain`}
                inputMode="url"
                autoComplete="off"
                autoCapitalize="none"
                spellCheck={false}
                autoFocus
                placeholder="example.com"
                maxLength={254}
                value={value}
                aria-invalid={error ? true : undefined}
                onChange={(event) => {
                  setValue(event.target.value);
                  setError(null);
                }}
              />
              {error ? <FieldError>{error}</FieldError> : null}
            </Field>
            {domain ? (
              <p className="text-pretty [overflow-wrap:anywhere]">
                {t(`effect.${rule}`, { domain })}
              </p>
            ) : null}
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
            <Button type="submit" disabled={pending || value.trim() === ""}>
              {pending ? <Spinner /> : null}
              {t(`rules.${rule}`)}
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}
