"use client";

import {
  BanIcon,
  CircleAlertIcon,
  MicIcon,
  MicOffIcon,
  UnplugIcon,
} from "lucide-react";
import { useTranslations } from "next-intl";
import {
  MicSelectorFooter,
  MicSelectorItem,
  MicSelectorItemChip,
  MicSelectorItemIcon,
  MicSelectorItemLabel,
  MicSelectorLevelMeter,
  MicSelectorList,
  MicSelectorListHeader,
  MicSelectorStatus,
  MicSelectorStatusAction,
  MicSelectorStatusDescription,
  MicSelectorStatusIcon,
  MicSelectorStatusTitle,
} from "@/components/ui/mic-selector";

/*
 * What a dictation microphone menu holds, inside its `MicSelectorPopover`
 * (the composer's and the settings page's): one screen per state that has
 * no list (access not asked yet, blocked, none found, busy, unsupported),
 * the devices with the system default marked, and the input level of the
 * picked one.
 */

export function MicrophoneOptions() {
  const t = useTranslations("chat.dictation.microphone");
  return (
    <>
      <MicSelectorStatus status="prompt">
        <MicSelectorStatusIcon>
          <MicIcon />
        </MicSelectorStatusIcon>
        <MicSelectorStatusTitle>{t("prompt.title")}</MicSelectorStatusTitle>
        <MicSelectorStatusDescription>
          {t("prompt.description")}
        </MicSelectorStatusDescription>
        <MicSelectorStatusAction>{t("prompt.action")}</MicSelectorStatusAction>
      </MicSelectorStatus>
      <MicSelectorStatus status="denied">
        <MicSelectorStatusIcon>
          <MicOffIcon />
        </MicSelectorStatusIcon>
        <MicSelectorStatusTitle>{t("denied.title")}</MicSelectorStatusTitle>
        <MicSelectorStatusDescription>
          {t("denied.description")}
        </MicSelectorStatusDescription>
        <MicSelectorStatusAction>{t("tryAgain")}</MicSelectorStatusAction>
      </MicSelectorStatus>
      <MicSelectorStatus status="empty">
        <MicSelectorStatusIcon>
          <UnplugIcon />
        </MicSelectorStatusIcon>
        <MicSelectorStatusTitle>{t("empty.title")}</MicSelectorStatusTitle>
        <MicSelectorStatusDescription>
          {t("empty.description")}
        </MicSelectorStatusDescription>
        <MicSelectorStatusAction>{t("empty.action")}</MicSelectorStatusAction>
      </MicSelectorStatus>
      <MicSelectorStatus status="unavailable">
        <MicSelectorStatusIcon>
          <CircleAlertIcon />
        </MicSelectorStatusIcon>
        <MicSelectorStatusTitle>
          {t("unavailable.title")}
        </MicSelectorStatusTitle>
        <MicSelectorStatusDescription>
          {t("unavailable.description")}
        </MicSelectorStatusDescription>
        <MicSelectorStatusAction>{t("tryAgain")}</MicSelectorStatusAction>
      </MicSelectorStatus>
      <MicSelectorStatus status="unsupported">
        <MicSelectorStatusIcon>
          <BanIcon />
        </MicSelectorStatusIcon>
        <MicSelectorStatusTitle>
          {t("unsupported.title")}
        </MicSelectorStatusTitle>
        <MicSelectorStatusDescription>
          {t("unsupported.description")}
        </MicSelectorStatusDescription>
      </MicSelectorStatus>
      <MicSelectorListHeader>{t("inputDevice")}</MicSelectorListHeader>
      <MicSelectorList>
        {(device) => (
          <MicSelectorItem key={device.id} value={device.id}>
            <MicSelectorItemIcon />
            <MicSelectorItemLabel title={device.label}>
              {device.label}
            </MicSelectorItemLabel>
            {device.isDefault ? (
              <MicSelectorItemChip>{t("default")}</MicSelectorItemChip>
            ) : null}
          </MicSelectorItem>
        )}
      </MicSelectorList>
      <MicSelectorFooter>
        <MicSelectorLevelMeter />
      </MicSelectorFooter>
    </>
  );
}
