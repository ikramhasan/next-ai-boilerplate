"use client";

import { useTranslations } from "next-intl";
import { useEffect, useEffectEvent, useState } from "react";
import { toast } from "@/components/ui/toast";
import { canCompactAfter } from "@/lib/ai/chat/compaction";
import type { ChatUIMessage } from "@/lib/ai/chat/types";
import type { ChatSession } from "@/lib/chat-ui/chat-session";
import { chatErrorText } from "@/lib/chat-ui/errors";
import { useChatApp } from "./chat-app-provider";

/*
 * "Compact now" in the composer's context meter: the conversation summarized
 * for the model through its latest answer (`src/lib/ai/chat/compact-now.ts`).
 * Offered only where it makes sense (`canCompactAfter`; the server decides
 * again). While it runs the chat is busy, as with an answer: a row says so,
 * Stop stops it and messages wait in the queue.
 */
export function useCompactNow({
  session,
  last,
  busy,
  offline,
  reload,
}: {
  session: ChatSession | null;
  last: ChatUIMessage | undefined;
  /** An answer is being written. */
  busy: boolean;
  offline: boolean;
  reload: () => Promise<void>;
}): (() => void) | undefined {
  const app = useChatApp();
  const t = useTranslations("chat");
  const [starting, setStarting] = useState(false);

  const ended = useEffectEvent((outcome: "done" | "failed") => {
    if (outcome === "done") {
      app.announce(t("message.compacted"));
    } else {
      toast.add({ title: t("composer.compactFailed"), type: "error" });
    }
  });
  useEffect(() => session?.onCompacted((outcome) => ended(outcome)), [session]);

  const free = !(busy || offline || starting);
  if (!(session && last && free && canCompactAfter(last))) {
    return undefined;
  }
  return () => {
    setStarting(true);
    session
      .compact(last.id)
      .then((refused) => {
        if (refused) {
          toast.add({ title: chatErrorText(t, refused), type: "error" });
          // The chat moved on elsewhere, or this copy of it is old.
          reload();
        }
      })
      .finally(() => setStarting(false));
  };
}
