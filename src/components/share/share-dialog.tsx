"use client";

import { useTranslations } from "next-intl";
import { useEffect, useEffectEvent, useRef, useState } from "react";
import { useChatApp } from "@/components/chat/chat-app-provider";
import { toast } from "@/components/ui/toast";
import type { ActionResult } from "@/lib/auth/action";
import type { ChatListItem } from "@/lib/chat-ui/chat-list";
import {
  removeShareRecipientAction,
  setSharePublicAction,
  shareChatWithPeopleAction,
  stopSharingAction,
  updateShareSnapshotAction,
} from "@/lib/sharing/actions";
import type { ChatShareSettings, ChatShareState } from "@/lib/sharing/types";
import { emailListMessage } from "./share-dialog-format";
import {
  type ShareDialogLoad,
  type ShareDialogPending,
  type ShareDialogStatus,
  ShareDialogView,
} from "./share-dialog-view";

/*
 * The share dialog wired to the server: it loads the chat's share when it
 * opens (`GET /api/chats/<id>/share`) and runs the sharing actions. Every
 * answer is the share as it is after the change, so it replaces what is
 * shown, and the chat's row in the sidebar takes its new `sharing` (the
 * tab's list store, and other tabs through the broadcast).
 *
 * Everything is keyed by chat: an answer that arrives after the dialog
 * moved on to another chat still updates the first chat's row, never the
 * dialog.
 *
 * Outcomes are said inside the dialog while it shows that chat (a toast
 * would cover its footer buttons), and as a toast once it has moved on.
 */

type Kind = "invite" | "access" | "update" | "stop" | `remove:${string}`;

interface Loaded {
  chatId: string;
  load: ShareDialogLoad;
}

function sharingOf(share: ChatShareState | null): ChatListItem["sharing"] {
  if (!share || share.removed) {
    return null;
  }
  return share.isPublic ? "public" : "restricted";
}

async function fetchShare(
  chatId: string,
  signal: AbortSignal,
): Promise<ChatShareSettings> {
  const response = await fetch(`/api/chats/${chatId}/share`, {
    cache: "no-store",
    signal,
  });
  if (!response.ok) {
    throw new Error(`share ${response.status}`);
  }
  return (await response.json()) as ChatShareSettings;
}

export function ShareDialog({
  chatId,
  open,
  onOpenChange,
}: {
  /** Kept while the dialog closes, so its content does not change. */
  chatId: string | null;
  open: boolean;
  onOpenChange: (open: boolean) => void;
}) {
  const t = useTranslations("sharing.outcomes");
  const app = useChatApp();
  const item = chatId ? app.findChat(chatId) : undefined;
  const [loaded, setLoaded] = useState<Loaded | null>(null);
  const [busy, setBusy] = useState<ReadonlySet<string>>(() => new Set());
  const [inviteError, setInviteError] = useState<{
    chatId: string;
    text: string;
  } | null>(null);
  const [status, setStatus] = useState<{
    chatId: string;
    status: ShareDialogStatus;
  } | null>(null);
  const [optimisticPublic, setOptimisticPublic] = useState<{
    chatId: string;
    isPublic: boolean;
  } | null>(null);
  // The chat the dialog shows now (read by answers that arrive later).
  const shown = useRef<string | null>(null);
  useEffect(() => {
    shown.current = open ? chatId : null;
  }, [open, chatId]);
  const request = useRef<AbortController | null>(null);

  function start(target: string) {
    request.current?.abort();
    const controller = new AbortController();
    request.current = controller;
    setLoaded(null);
    fetchShare(target, controller.signal)
      .then((settings) =>
        setLoaded({ chatId: target, load: { status: "ready", ...settings } }),
      )
      .catch(() => {
        if (!controller.signal.aborted) {
          setLoaded({ chatId: target, load: { status: "error" } });
        }
      });
  }

  const startOnOpen = useEffectEvent(start);
  useEffect(() => {
    if (!(open && chatId)) {
      return;
    }
    setInviteError(null);
    setStatus(null);
    startOnOpen(chatId);
    return () => request.current?.abort();
  }, [open, chatId]);

  if (!chatId) {
    return null;
  }
  const id = chatId;

  const key = (kind: Kind) => `${id}\u0000${kind}`;
  const isBusy = (kind: Kind) => busy.has(key(kind));
  function mark(kind: Kind, on: boolean) {
    setBusy((current) => {
      const next = new Set(current);
      if (on) {
        next.add(key(kind));
      } else {
        next.delete(key(kind));
      }
      return next;
    });
  }

  /** The server's state after a change: the row, other tabs, the dialog. */
  function apply(share: ChatShareState | null) {
    // Shown at once; the replica's next pull brings the same row.
    app.sync.overlay(id, { sharing: sharingOf(share) }, "listed", 10_000);
    void app.sync.requestPull("share-changed");
    if (shown.current === id) {
      setLoaded((current) => ({
        chatId: id,
        load: {
          status: "ready",
          share,
          publicLinks:
            current?.chatId === id && current.load.status === "ready"
              ? current.load.publicLinks
              : true,
        },
      }));
    }
  }

  /** Say how a change went: in the dialog if it still shows this chat. */
  function say(tone: ShareDialogStatus["tone"], text: string) {
    if (shown.current === id) {
      setStatus({ chatId: id, status: { tone, text } });
    } else {
      toast.add({ title: text, type: tone === "error" ? "error" : undefined });
    }
  }
  const failed = (message: string) => say("error", message);

  async function run<T>(
    kind: Kind,
    action: () => Promise<ActionResult<T>>,
    fallback: string,
  ): Promise<ActionResult<T>> {
    setStatus(null);
    mark(kind, true);
    try {
      return await action();
    } catch {
      return { ok: false, status: 500, error: fallback };
    } finally {
      mark(kind, false);
    }
  }

  const load: ShareDialogLoad =
    loaded && loaded.chatId === id
      ? loaded.load
      : { status: "loading", shared: (item?.sharing ?? null) !== null };

  const removing = [...busy]
    .filter((entry) => entry.startsWith(`${id}\u0000remove:`))
    .map((entry) => entry.slice(`${id}\u0000remove:`.length));
  const pending: ShareDialogPending = {
    invite: isBusy("invite"),
    access: isBusy("access"),
    update: isBusy("update"),
    stop: isBusy("stop"),
    removing,
    publicTarget:
      optimisticPublic?.chatId === id ? optimisticPublic.isPublic : null,
  };

  return (
    <ShareDialogView
      open={open}
      onOpenChange={onOpenChange}
      title={item?.title ?? null}
      load={load}
      pending={pending}
      status={status?.chatId === id ? status.status : null}
      inviteError={inviteError?.chatId === id ? inviteError.text : null}
      finalFocus={() =>
        document.querySelector<HTMLElement>(
          `[data-chat-id="${id}"] [data-sidebar="menu-action"]`,
        )
      }
      onRetry={() => start(id)}
      onInvite={async (emails) => {
        setInviteError(null);
        const before =
          load.status === "ready" ? (load.share?.recipients.length ?? 0) : 0;
        const result = await run(
          "invite",
          () => shareChatWithPeopleAction({ chatId: id, emails }),
          t("inviteFailed"),
        );
        if (!result.ok) {
          setInviteError({ chatId: id, text: result.error });
          return false;
        }
        const { share, failed: unsent } = result.data;
        apply(share);
        // Who was not emailed is marked on their row; this is only said.
        if (unsent.length > 0) {
          const list = emailListMessage(unsent);
          say(
            "success",
            t("emailsFailed", {
              emails: t(list.key, list.values),
              count: unsent.length,
            }),
          );
          return true;
        }
        const added = Math.max(0, share.recipients.length - before);
        if (added > 0) {
          say("success", t("invited", { count: added }));
        }
        return true;
      }}
      onRemove={async (email) => {
        const result = await run(
          `remove:${email}`,
          () => removeShareRecipientAction({ chatId: id, email }),
          t("removeFailed"),
        );
        if (!result.ok) {
          failed(result.error);
          return;
        }
        apply(result.data);
        say("success", t("removed", { email }));
      }}
      onSetPublic={async (isPublic) => {
        setOptimisticPublic({ chatId: id, isPublic });
        const result = await run(
          "access",
          () => setSharePublicAction({ chatId: id, isPublic }),
          t("accessFailed"),
        );
        setOptimisticPublic((current) =>
          current?.chatId === id ? null : current,
        );
        if (!result.ok) {
          failed(result.error);
          return;
        }
        apply(result.data);
      }}
      onUpdateSnapshot={async () => {
        const result = await run(
          "update",
          () => updateShareSnapshotAction({ chatId: id }),
          t("updateFailed"),
        );
        if (!result.ok) {
          failed(result.error);
          return;
        }
        apply(result.data);
        say("success", t("updated"));
      }}
      onStopSharing={async () => {
        const result = await run(
          "stop",
          () => stopSharingAction({ chatId: id }),
          t("stopFailed"),
        );
        if (!result.ok) {
          failed(result.error);
          return;
        }
        apply(null);
        say("success", t("stopped"));
      }}
    />
  );
}
