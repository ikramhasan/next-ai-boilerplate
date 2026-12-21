"use client";

import { useTranslations } from "next-intl";
import { useId } from "react";
import { usePermissionMode } from "@/components/chat/use-permission-mode";
import {
  Field,
  FieldContent,
  FieldDescription,
  FieldLabel,
  FieldTitle,
} from "@/components/ui/field";
import { RadioGroup, RadioGroupItem } from "@/components/ui/radio-group";
import { Spinner } from "@/components/ui/spinner";
import type {
  PermissionModeSeed,
  SavePermissionMode,
} from "@/lib/chat-ui/permission-mode-store";
import {
  TOOL_PERMISSION_MODES,
  type ToolPermissionMode,
} from "@/lib/connections/types";
import { SettingsSection } from "./settings-section";

/*
 * Whether the assistant asks before acting for the user: one choice for
 * every chat, saved the moment it changes. The radio moves at once
 * (optimistic); a failed save puts it back and says so in a toast. The
 * same store as the composer's model picker (`usePermissionMode`), so the two
 * never disagree on one screen, and the same words
 * (`chat.permissions.modes`).
 */

function isMode(value: unknown): value is ToolPermissionMode {
  return (TOOL_PERMISSION_MODES as readonly unknown[]).includes(value);
}

export function PermissionsSection({
  initial,
  onSave,
}: {
  /** The saved mode, as the page's render read it. */
  initial: PermissionModeSeed;
  /** Saves to the account unless given (stories). */
  onSave?: SavePermissionMode;
}) {
  const id = useId();
  const t = useTranslations("settings.permissions");
  const tModes = useTranslations("chat.permissions.modes");
  const permission = usePermissionMode(initial, onSave);
  const shown = permission.mode ?? initial.mode;
  return (
    <SettingsSection
      id="permissions"
      title={t("title")}
      description={t("description")}
      action={
        permission.saving ? (
          <span className="flex h-6 items-center gap-1.5 text-muted-foreground text-xs">
            <Spinner size="sm" />
            {t("saving")}
          </span>
        ) : null
      }
    >
      <RadioGroup
        aria-label={t("groupLabel")}
        value={shown}
        onValueChange={(next) => {
          if (isMode(next) && next !== shown) {
            permission.change(next);
          }
        }}
        className="gap-3 *:data-[slot=field-label]:not-first:mt-0"
      >
        {TOOL_PERMISSION_MODES.map((value) => (
          <FieldLabel key={value} htmlFor={`${id}-${value}`}>
            <Field orientation="horizontal" className="items-start">
              <RadioGroupItem
                id={`${id}-${value}`}
                value={value}
                aria-labelledby={`${id}-${value}-title`}
                aria-describedby={`${id}-${value}-description`}
                className="mt-0.5"
              />
              <FieldContent>
                <FieldTitle id={`${id}-${value}-title`}>
                  {tModes(`${value}.title`)}
                </FieldTitle>
                <FieldDescription
                  id={`${id}-${value}-description`}
                  className="text-pretty"
                >
                  {tModes(`${value}.description`)}
                </FieldDescription>
              </FieldContent>
            </Field>
          </FieldLabel>
        ))}
      </RadioGroup>
      <p className="text-pretty text-muted-foreground text-xs">
        {shown === "bypass" ? t("bypassNote") : t("askNote")}
      </p>
    </SettingsSection>
  );
}
