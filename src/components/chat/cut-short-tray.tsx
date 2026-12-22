"use client";

import { ArrowRightIcon, PauseIcon } from "lucide-react";
import { useTranslations } from "next-intl";
import { Button } from "@/components/ui/button";
import { TrayHeader, TrayMark } from "./tray-parts";

/**
 * The composer's tray for a latest answer that ended before it was finished
 * (`cutShortOf`): why, and "Continue", sent as the user's own message.
 */
export function CutShortTray({
  reason,
  disabled,
  onContinue,
}: {
  reason: "paused" | "length";
  /** Nothing can be sent now (offline). */
  disabled: boolean;
  onContinue: (text: string) => void;
}) {
  const t = useTranslations("chat.message");
  return (
    <section data-slot="cut-short-tray" data-reason={reason}>
      <TrayHeader
        mark={
          <TrayMark>
            <PauseIcon />
          </TrayMark>
        }
        title={t(`cutShort.${reason}`)}
        actions={
          <Button
            size="sm"
            disabled={disabled}
            onClick={() => onContinue(t("continue"))}
          >
            {t("continue")}
            <ArrowRightIcon aria-hidden />
          </Button>
        }
      />
    </section>
  );
}
