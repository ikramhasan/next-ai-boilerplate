"use client";

import { useTranslations } from "next-intl";
import { useEffect, useId, useState } from "react";
import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogBody,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import {
  Field,
  FieldDescription,
  FieldError,
  FieldGroup,
  FieldLabel,
} from "@/components/ui/field";
import { Input } from "@/components/ui/input";
import { Spinner } from "@/components/ui/spinner";
import type { McpPrompt } from "@/lib/mcp/types";

/*
 * A server's prompt: what it wants to know, with the values it suggests
 * while typing, then into a new chat's draft, where the user reads it
 * before sending. The prompt's words are the server's: only ever text.
 */

const SUGGEST_AFTER_MS = 300;

type Suggest = (
  argument: string,
  value: string,
  others: Record<string, string>,
) => Promise<string[]>;

function ArgumentField({
  argument,
  value,
  onChange,
  suggest,
  others,
}: {
  argument: McpPrompt["arguments"][number];
  value: string;
  onChange: (value: string) => void;
  suggest: Suggest | null;
  others: Record<string, string>;
}) {
  const t = useTranslations("chat.servers");
  const id = useId();
  const [values, setValues] = useState<string[]>([]);
  const [focused, setFocused] = useState(false);
  const context = JSON.stringify(others);
  useEffect(() => {
    if (!(suggest && focused)) {
      return;
    }
    let current = true;
    const timer = setTimeout(() => {
      suggest(argument.name, value, JSON.parse(context))
        .then((found) => {
          if (current) {
            setValues(found);
          }
        })
        .catch(() => undefined);
    }, SUGGEST_AFTER_MS);
    return () => {
      current = false;
      clearTimeout(timer);
    };
  }, [suggest, focused, argument.name, value, context]);
  return (
    <Field>
      <FieldLabel htmlFor={id} className="[overflow-wrap:anywhere]">
        {argument.name}
        {argument.required ? null : (
          <span className="font-normal text-muted-foreground">
            {t("optional")}
          </span>
        )}
      </FieldLabel>
      <Input
        id={id}
        value={value}
        list={values.length > 0 ? `${id}-values` : undefined}
        autoComplete="off"
        maxLength={10_000}
        onFocus={() => setFocused(true)}
        onBlur={() => setFocused(false)}
        onChange={(event) => onChange(event.target.value)}
      />
      <datalist id={`${id}-values`}>
        {values.map((entry) => (
          <option key={entry} value={entry} />
        ))}
      </datalist>
      {argument.description ? (
        <FieldDescription>{argument.description}</FieldDescription>
      ) : null}
    </Field>
  );
}

export function PromptDialog({
  prompt,
  onClose,
  onUse,
  suggest,
}: {
  prompt: McpPrompt;
  onClose: () => void;
  /** Resolves to an error in the viewer's language, or null when done. */
  onUse: (values: Record<string, string>) => Promise<string | null>;
  suggest: Suggest | null;
}) {
  const t = useTranslations("connections.servers.page");
  const tServers = useTranslations("chat.servers");
  const tActions = useTranslations("common.actions");
  const [values, setValues] = useState<Record<string, string>>({});
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  async function use() {
    const missing = prompt.arguments.some(
      (argument) => argument.required && !values[argument.name]?.trim(),
    );
    if (missing || busy) {
      setError(missing ? tServers("invalid.required") : null);
      return;
    }
    setBusy(true);
    setError(null);
    const problem = await onUse(
      Object.fromEntries(
        Object.entries(values).filter(([, value]) => value !== ""),
      ),
    );
    setBusy(false);
    setError(problem);
    if (problem === null) {
      // The page may be kept, hidden, for when the user comes back.
      onClose();
    }
  }

  return (
    <Dialog open onOpenChange={(open) => (open ? undefined : onClose())}>
      <DialogContent>
        <DialogHeader>
          <DialogTitle className="pe-8 [overflow-wrap:anywhere]">
            {prompt.title ?? prompt.name}
          </DialogTitle>
          {prompt.description ? (
            <DialogDescription className="line-clamp-4 [overflow-wrap:anywhere]">
              {prompt.description}
            </DialogDescription>
          ) : null}
        </DialogHeader>
        <form
          className="flex min-h-0 flex-col gap-5"
          noValidate
          onSubmit={(event) => {
            event.preventDefault();
            use().catch(() => setBusy(false));
          }}
        >
          <DialogBody>
            <FieldGroup>
              {prompt.arguments.map((argument) => {
                const { [argument.name]: value = "", ...others } = values;
                return (
                  <ArgumentField
                    key={argument.name}
                    argument={argument}
                    value={value}
                    others={others}
                    suggest={suggest}
                    onChange={(next) =>
                      setValues((all) => ({ ...all, [argument.name]: next }))
                    }
                  />
                );
              })}
              <FieldError>{error}</FieldError>
            </FieldGroup>
          </DialogBody>
          <DialogFooter>
            <Button type="button" variant="tertiary" onClick={onClose}>
              {tActions("cancel")}
            </Button>
            <Button type="submit" aria-disabled={busy || undefined}>
              {busy ? <Spinner size="sm" /> : null}
              {t("insert")}
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}
