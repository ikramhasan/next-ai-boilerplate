"use client";

import { useTranslations } from "next-intl";
import { useEffect, useSyncExternalStore } from "react";
import { toast } from "@/components/ui/toast";
import {
  PermissionModeError,
  type PermissionModeSeed,
  type PermissionModeSnapshot,
  type SavePermissionMode,
} from "@/lib/chat-ui/permission-mode-store";
import { setToolPermissionModeAction } from "@/lib/connections/actions";
import type { ToolPermissionMode } from "@/lib/connections/types";
import { useChatApp } from "./chat-app-provider";

/*
 * The permission mode for a surface that shows or changes it (the
 * composer's model picker, the settings page): one store per app
 * (`ChatAppProvider.permissions`), seeded by the server's render of the
 * page, changed optimistically and saved to the account. A failed save
 * puts the previous mode back and says so in a toast.
 *
 * A mode's words (title, short label, description) are
 * `chat.permissions.modes.<mode>`, the same everywhere a mode is named.
 */

const saveToAccount: SavePermissionMode = async (mode) => {
  const result = await setToolPermissionModeAction({ mode });
  return result.ok ? { ok: true } : { ok: false, error: result.error };
};

const SERVER_SNAPSHOT: PermissionModeSnapshot = { mode: null, saving: false };

export interface PermissionModeControl {
  /** Null until known (a surface shows a neutral placeholder). */
  mode: ToolPermissionMode | null;
  saving: boolean;
  change: (mode: ToolPermissionMode) => void;
}

export function usePermissionMode(
  initial: PermissionModeSeed | null,
  save: SavePermissionMode = saveToAccount,
): PermissionModeControl {
  const { permissions } = useChatApp();
  const t = useTranslations("chat.permissions");
  useEffect(() => {
    if (initial) {
      permissions.seed(initial);
    }
  }, [permissions, initial]);
  const snapshot = useSyncExternalStore(
    permissions.subscribe,
    permissions.get,
    () => SERVER_SNAPSHOT,
  );
  return {
    // Before the first seed lands (the server render, the first paint),
    // the page's own value.
    mode: snapshot.mode ?? initial?.mode ?? null,
    saving: snapshot.saving,
    change: (mode) => {
      if (mode === (snapshot.mode ?? initial?.mode)) {
        return;
      }
      permissions.change(mode, save).catch((error: unknown) => {
        // A refusal carries the server's sentence, already in the
        // viewer's language; anything else is worded here.
        const failure =
          error instanceof PermissionModeError ? error.failure : null;
        toast.add({
          title: t("saveFailed"),
          description:
            failure?.code === "refused"
              ? failure.message
              : t("saveFailedOffline"),
          type: "error",
        });
      });
    },
  };
}
