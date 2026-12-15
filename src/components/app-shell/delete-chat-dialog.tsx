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
import { useChatTitle } from "./conversation-list";

/** Deleting can't be undone, so it asks first. */
export function DeleteChatDialog({
  open,
  title,
  onConfirm,
  onCancel,
}: {
  open: boolean;
  title: string | null;
  onConfirm: () => void;
  onCancel: () => void;
}) {
  const t = useTranslations("shell.deleteDialog");
  const tc = useTranslations("common.actions");
  const chatTitle = useChatTitle();
  return (
    <AlertDialog
      open={open}
      onOpenChange={(next) => {
        if (!next) {
          onCancel();
        }
      }}
    >
      <AlertDialogContent className="sm:max-w-100">
        <AlertDialogHeader>
          <AlertDialogMedia status="danger" />
          <AlertDialogTitle>{t("title")}</AlertDialogTitle>
        </AlertDialogHeader>
        <AlertDialogBody>
          <p className="text-pretty wrap-break-word">
            {t.rich("body", {
              title: chatTitle(title),
              strong: (chunks) => (
                <strong className="font-medium text-foreground">
                  {chunks}
                </strong>
              ),
            })}
          </p>
        </AlertDialogBody>
        <AlertDialogFooter>
          <AlertDialogCancel>{tc("cancel")}</AlertDialogCancel>
          <AlertDialogCancel variant="destructive" onClick={onConfirm}>
            {t("confirm")}
          </AlertDialogCancel>
        </AlertDialogFooter>
      </AlertDialogContent>
    </AlertDialog>
  );
}
