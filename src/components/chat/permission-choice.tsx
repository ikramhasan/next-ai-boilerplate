"use client";

import { Radio as RadioPrimitive } from "@base-ui/react/radio";
import { RadioGroup as RadioGroupPrimitive } from "@base-ui/react/radio-group";
import { cn } from "cn";
import { ShieldAlertIcon, ShieldCheckIcon } from "lucide-react";
import { useTranslations } from "next-intl";
import { type RefObject, useId } from "react";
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
import { ModelSelectorSection } from "@/components/ui/model-selector";
import { Skeleton } from "@/components/ui/skeleton";
import { Spinner } from "@/components/ui/spinner";
import {
  TOOL_PERMISSION_MODES,
  type ToolPermissionMode,
} from "@/lib/connections/types";

/*
 * The permission choice inside the model picker, under Effort: whether the
 * assistant asks before acting (sending, creating, changing or deleting in
 * connected apps, emailing you, big jobs it asks about). Two segments,
 * "Ask" and "Bypass", the risky one in the caution tint when chosen.
 * Picking Ask is immediate; picking Bypass hands over to the model picker,
 * which closes the popover and asks with `ConfirmBypassDialog` each time.
 * The same choice as Settings → Permissions, saved to the account for
 * every chat; the model picker's trigger carries the caution while it is on.
 */

export interface PermissionControl {
  /** Null until known: a neutral placeholder. */
  mode: ToolPermissionMode | null;
  /** A change is being saved. */
  saving: boolean;
  onChange: (mode: ToolPermissionMode) => void;
}

function isMode(value: unknown): value is ToolPermissionMode {
  return (TOOL_PERMISSION_MODES as readonly unknown[]).includes(value);
}

export const PERMISSION_ICONS = {
  ask: ShieldCheckIcon,
  bypass: ShieldAlertIcon,
} as const satisfies Record<ToolPermissionMode, unknown>;

export function PermissionChoice({
  mode,
  saving,
  onChange,
  onRequestBypass,
}: PermissionControl & {
  /** Bypass was picked: confirm before `onChange("bypass")`. */
  onRequestBypass: () => void;
}) {
  const t = useTranslations("chat.permissions");
  const labelId = useId();
  return (
    <ModelSelectorSection data-slot="permission-choice">
      <span id={labelId} className="text-xs text-muted-foreground">
        {t("label")}
      </span>
      {mode === null ? (
        <Skeleton className="h-8.5 rounded-[10px]" />
      ) : (
        <RadioGroupPrimitive
          aria-labelledby={labelId}
          aria-busy={saving || undefined}
          value={mode}
          onValueChange={(next) => {
            if (!isMode(next) || next === mode) {
              return;
            }
            if (next === "bypass") {
              onRequestBypass();
            } else {
              onChange(next);
            }
          }}
          className="grid grid-cols-2 gap-0.75 rounded-[10px] bg-default p-0.75"
        >
          {TOOL_PERMISSION_MODES.map((value) => {
            const Icon = PERMISSION_ICONS[value];
            const checked = value === mode;
            return (
              <RadioPrimitive.Root
                key={value}
                value={value}
                data-mode={value}
                className={cn(
                  "flex h-7 min-w-0 cursor-pointer items-center justify-center gap-1.5 rounded-[7px] px-2 font-medium text-muted-foreground outline-none no-highlight select-none [transition:background-color_150ms_var(--ease-out-quint),color_150ms_var(--ease-out-quint)] hover:text-foreground focus-visible:focus-ring motion-reduce:transition-none [&_svg]:size-3.5 [&_svg]:shrink-0",
                  "data-checked:bg-segment data-checked:text-foreground data-checked:shadow-surface",
                  value === "bypass" &&
                    "data-checked:bg-warning-soft data-checked:text-warning-soft-foreground data-checked:shadow-none",
                )}
              >
                {checked && saving ? (
                  <Spinner size="sm" />
                ) : (
                  <Icon aria-hidden />
                )}
                <span className="truncate">{t(`modes.${value}.short`)}</span>
              </RadioPrimitive.Root>
            );
          })}
        </RadioGroupPrimitive>
      )}
    </ModelSelectorSection>
  );
}

/** Asked every time Bypass is picked; Ask needs no confirmation. */
export function ConfirmBypassDialog({
  open,
  onOpenChange,
  onConfirm,
  finalFocus,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  onConfirm: () => void;
  /** Where focus lands once it closes (the popover it came from is gone). */
  finalFocus?: RefObject<HTMLElement | null>;
}) {
  const t = useTranslations("chat.permissions");
  const tCommon = useTranslations("common.actions");
  return (
    <AlertDialog open={open} onOpenChange={onOpenChange}>
      <AlertDialogContent className="sm:max-w-100" finalFocus={finalFocus}>
        <AlertDialogHeader>
          <AlertDialogMedia status="warning">
            <ShieldAlertIcon />
          </AlertDialogMedia>
          <AlertDialogTitle className="text-pretty">
            {t("confirm.title")}
          </AlertDialogTitle>
        </AlertDialogHeader>
        <AlertDialogBody className="flex flex-col gap-2">
          <p className="text-pretty">{t("confirm.body")}</p>
          <p className="text-pretty text-muted-foreground">
            {t("confirm.scope")}
          </p>
        </AlertDialogBody>
        <AlertDialogFooter>
          <AlertDialogCancel>{tCommon("cancel")}</AlertDialogCancel>
          <Button
            onClick={() => {
              onOpenChange(false);
              onConfirm();
            }}
          >
            {t("confirm.action")}
          </Button>
        </AlertDialogFooter>
      </AlertDialogContent>
    </AlertDialog>
  );
}
