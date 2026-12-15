"use client";

import { MicIcon } from "lucide-react";
import { useTranslations } from "next-intl";
import { useState } from "react";
import { MicrophoneOptions } from "@/components/dictation/microphone-options";
import { useDictationMicrophone } from "@/components/dictation/use-dictation-microphone";
import {
  MicSelector,
  MicSelectorDescription,
  type MicSelectorDevice,
  MicSelectorLabel,
  MicSelectorPopover,
  MicSelectorTrigger,
  MicSelectorValue,
} from "@/components/ui/mic-selector";
import { SettingsSection } from "./settings-section";

/*
 * The microphone dictation listens to, saved in this browser only (the
 * same choice as the composer's menu, `useDictationMicrophone`). Opening
 * the list previews the picked device on the level meter; nothing listens
 * while it is closed.
 */

export function DictationSection({
  devices,
  getStream,
}: {
  /** A fixed list in place of the browser's (stories). */
  devices?: readonly MicSelectorDevice[];
  /** Opens a device for the level meter (stories). */
  getStream?: (deviceId: string | null) => Promise<MediaStream>;
}) {
  const t = useTranslations("settings.dictation");
  const tMicrophone = useTranslations("chat.dictation.microphone");
  const microphone = useDictationMicrophone({ devices });
  const [open, setOpen] = useState(false);
  return (
    <SettingsSection
      id="microphone"
      title={t("title")}
      description={t("description")}
    >
      <MicSelector
        variant="select"
        deviceId={microphone.deviceId}
        onDeviceChange={(deviceId) => {
          // The selector's fallback for an unplugged device: keep the
          // choice for when it is back (it resolves to the default now).
          if (deviceId === null && !open) {
            return;
          }
          microphone.choose(deviceId);
        }}
        devices={devices}
        getStream={getStream}
        open={open}
        onOpenChange={setOpen}
        className="max-w-md"
      >
        <MicSelectorLabel>{t("label")}</MicSelectorLabel>
        <MicSelectorTrigger>
          <MicIcon />
          <MicSelectorValue placeholder={tMicrophone("choose")} />
        </MicSelectorTrigger>
        <MicSelectorDescription className="text-pretty">
          {t("note")}
        </MicSelectorDescription>
        <MicSelectorPopover>
          <MicrophoneOptions />
        </MicSelectorPopover>
      </MicSelector>
    </SettingsSection>
  );
}
