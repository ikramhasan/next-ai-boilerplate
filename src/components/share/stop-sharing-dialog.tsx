"use client";

import { useTranslations } from "next-intl";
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

/** "Stop sharing?", from the share dialog and from "Shared by me". */
export function StopSharingDialog({
  open,
  onOpenChange,
  onConfirm,
  finalFocus,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  onConfirm: () => void;
  /** Where focus goes on close. */
  finalFocus?: () => HTMLElement | true | null;
}) {
  const t = useTranslations("sharing.stop");
  return (
    <AlertDialog open={open} onOpenChange={onOpenChange}>
      <AlertDialogContent className="sm:max-w-100" finalFocus={finalFocus}>
        <AlertDialogHeader>
          <AlertDialogMedia status="danger" />
          <AlertDialogTitle>{t("confirmTitle")}</AlertDialogTitle>
        </AlertDialogHeader>
        <AlertDialogBody>
          <p className="text-pretty">{t("confirmBody")}</p>
        </AlertDialogBody>
        <AlertDialogFooter>
          <AlertDialogCancel>{t("cancel")}</AlertDialogCancel>
          <AlertDialogCancel variant="destructive" onClick={onConfirm}>
            {t("confirm")}
          </AlertDialogCancel>
        </AlertDialogFooter>
      </AlertDialogContent>
    </AlertDialog>
  );
}
