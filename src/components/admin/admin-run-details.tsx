"use client";

import { ListTreeIcon } from "lucide-react";
import { useTranslations } from "next-intl";
import { useState } from "react";
import { Button } from "@/components/ui/button";
import { RunInspector } from "@/components/ui/run-inspector";
import { fetchAdmin } from "./fetch-admin";

/*
 * What happened behind a user's chat (`getAdminChatRuns`), from their chat
 * list or the read-only view. Opening it is recorded like opening the chat.
 */

export interface RunDetailsChat {
  id: string;
  title: string | null;
}

export function AdminRunDetails({
  userId,
  chat,
  open,
  onOpenChange,
}: {
  userId: string;
  /** Stays while the panel closes, so its content holds. */
  chat: RunDetailsChat | null;
  open: boolean;
  onOpenChange: (open: boolean) => void;
}) {
  return (
    <RunInspector
      open={open}
      onOpenChange={onOpenChange}
      url={
        chat
          ? `/api/admin/users/${encodeURIComponent(userId)}/chats/${encodeURIComponent(chat.id)}/runs`
          : null
      }
      description={chat?.title}
      fetcher={fetchAdmin}
    />
  );
}

/** The read-only view's button for the chat it shows. */
export function AdminRunDetailsButton({
  userId,
  chat,
}: {
  userId: string;
  chat: RunDetailsChat;
}) {
  const t = useTranslations("usage.runInspector");
  const [open, setOpen] = useState(false);
  return (
    <>
      <Button variant="tertiary" size="sm" onClick={() => setOpen(true)}>
        <ListTreeIcon />
        {t("title")}
      </Button>
      <AdminRunDetails
        userId={userId}
        chat={chat}
        open={open}
        onOpenChange={setOpen}
      />
    </>
  );
}
