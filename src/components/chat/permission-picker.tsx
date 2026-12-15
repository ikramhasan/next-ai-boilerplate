"use client";

import { cn } from "cn";
import {
  ChevronDownIcon,
  SettingsIcon,
  ShieldAlertIcon,
  ShieldCheckIcon,
} from "lucide-react";
import { useTranslations } from "next-intl";
import { useState } from "react";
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
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuGroup,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuRadioGroup,
  DropdownMenuRadioItem,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { Skeleton } from "@/components/ui/skeleton";
import { Spinner } from "@/components/ui/spinner";
import { Link } from "@/i18n/navigation";
import {
  TOOL_PERMISSION_MODES,
  type ToolPermissionMode,
} from "@/lib/connections/types";

/*
 * The composer's permission control, next to the model picker: whether the
 * assistant asks before acting (sending, creating, changing or deleting in
 * connected apps, emailing you, big jobs it asks about). The trigger shows
 * the mode at a glance; "Bypass" is tinted as a caution. The menu is two
 * rows that cannot be mistaken for each other: names that do not mirror
 * one another and match the trigger's, one short line each (the full
 * explanation is the confirmation's and the settings page's), and the
 * risky one in the caution tint. On a phone both
 * shrink to their icon (the tint still marks bypass): with the attach
 * button, the model picker, the context meter, the microphone and Send,
 * a label does not fit in a 390px toolbar. Switching to bypass asks for
 * confirmation each time; switching back is immediate. The same choice as
 * Settings → Permissions, saved to the account for every chat.
 *
 * Presentational: the chat screen passes the shared store's state.
 */

const PERMISSION_SETTINGS_HREF = "/settings/permissions";

function isMode(value: unknown): value is ToolPermissionMode {
  return (TOOL_PERMISSION_MODES as readonly unknown[]).includes(value);
}

/** The trigger's box before the mode is known: neutral, the same size. */
function PermissionPickerSkeleton() {
  return (
    <Skeleton
      data-slot="permission-picker-skeleton"
      className="h-9 w-10 rounded-3xl sm:w-19 md:h-8"
    />
  );
}

export function PermissionPicker({
  mode,
  saving = false,
  onChange,
  disabled,
}: {
  /** Null until known: a neutral placeholder of the same size. */
  mode: ToolPermissionMode | null;
  /** A change is being saved. */
  saving?: boolean;
  onChange: (mode: ToolPermissionMode) => void;
  disabled?: boolean;
}) {
  const [confirming, setConfirming] = useState(false);
  const t = useTranslations("chat.permissions");
  const tCommon = useTranslations("common.actions");
  if (mode === null) {
    return <PermissionPickerSkeleton />;
  }
  const bypass = mode === "bypass";
  const Icon = bypass ? ShieldAlertIcon : ShieldCheckIcon;
  return (
    <>
      <DropdownMenu>
        <DropdownMenuTrigger
          disabled={disabled}
          render={
            <Button
              variant="ghost"
              size="sm"
              data-slot="permission-picker-trigger"
              data-mode={mode}
              aria-label={t("trigger", { mode: t(`modes.${mode}.title`) })}
              aria-busy={saving || undefined}
              className={cn(
                "gap-1.5 ps-2 pe-1.5 aria-expanded:active:scale-none [&_svg:not([class*='size-'])]:size-4",
                bypass &&
                  "bg-warning-soft text-warning-soft-foreground hover:bg-warning-soft-hover active:bg-warning-soft-hover aria-expanded:bg-warning-soft-hover",
              )}
            />
          }
        >
          {saving ? <Spinner size="sm" /> : <Icon aria-hidden />}
          <span className="max-w-24 truncate max-sm:sr-only">
            {t(`modes.${mode}.short`)}
          </span>
          <ChevronDownIcon
            aria-hidden
            className="size-3.5! text-muted-foreground max-sm:hidden"
          />
        </DropdownMenuTrigger>
        <DropdownMenuContent
          align="start"
          side="top"
          className="w-[min(17.5rem,calc(100svw-2rem))]"
        >
          <DropdownMenuGroup>
            <DropdownMenuLabel>{t("label")}</DropdownMenuLabel>
            <DropdownMenuRadioGroup
              value={mode}
              onValueChange={(next) => {
                if (!isMode(next) || next === mode) {
                  return;
                }
                if (next === "bypass") {
                  setConfirming(true);
                } else {
                  onChange(next);
                }
              }}
            >
              {TOOL_PERMISSION_MODES.map((value) => {
                const risky = value === "bypass";
                const ModeIcon = risky ? ShieldAlertIcon : ShieldCheckIcon;
                return (
                  <DropdownMenuRadioItem
                    key={value}
                    value={value}
                    closeOnClick
                    // The mode's icon leads; the checkmark trails.
                    className="gap-2.5 ps-2 pe-9 data-checked:bg-default-soft *:data-[slot=dropdown-menu-radio-item-indicator]:start-auto *:data-[slot=dropdown-menu-radio-item-indicator]:end-2.5 *:data-[slot=dropdown-menu-radio-item-indicator]:text-foreground"
                  >
                    <span
                      aria-hidden
                      className={cn(
                        "flex size-7 shrink-0 items-center justify-center rounded-lg",
                        risky ? "bg-warning-soft" : "bg-default",
                      )}
                    >
                      <ModeIcon
                        className={
                          risky
                            ? "text-warning-soft-foreground"
                            : "text-foreground"
                        }
                      />
                    </span>
                    <span className="flex min-w-0 flex-col">
                      <span>{t(`modes.${value}.title`)}</span>
                      <span className="text-xs font-normal text-pretty text-muted-foreground">
                        {t(`modes.${value}.hint`)}
                      </span>
                    </span>
                  </DropdownMenuRadioItem>
                );
              })}
            </DropdownMenuRadioGroup>
          </DropdownMenuGroup>
          <DropdownMenuSeparator />
          <DropdownMenuItem render={<Link href={PERMISSION_SETTINGS_HREF} />}>
            <SettingsIcon />
            {t("settingsLink")}
          </DropdownMenuItem>
        </DropdownMenuContent>
      </DropdownMenu>
      <AlertDialog open={confirming} onOpenChange={setConfirming}>
        <AlertDialogContent className="sm:max-w-100">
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
                setConfirming(false);
                onChange("bypass");
              }}
            >
              {t("confirm.action")}
            </Button>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </>
  );
}
