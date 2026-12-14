"use client";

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
import { UNTITLED } from "./conversation-list";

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
          <AlertDialogTitle>Delete this chat?</AlertDialogTitle>
        </AlertDialogHeader>
        <AlertDialogBody>
          <p className="text-pretty wrap-break-word">
            <strong className="font-medium text-foreground">
              {title ?? UNTITLED}
            </strong>{" "}
            and its messages, attachments and run history will be deleted for
            good. To keep it out of the way instead, archive it.
          </p>
        </AlertDialogBody>
        <AlertDialogFooter>
          <AlertDialogCancel>Cancel</AlertDialogCancel>
          <AlertDialogCancel variant="destructive" onClick={onConfirm}>
            Delete chat
          </AlertDialogCancel>
        </AlertDialogFooter>
      </AlertDialogContent>
    </AlertDialog>
  );
}
