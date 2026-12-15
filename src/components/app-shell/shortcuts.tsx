"use client";

import { useTranslations } from "next-intl";
import { useEffect, useEffectEvent, useSyncExternalStore } from "react";
import {
  Dialog,
  DialogBody,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { Kbd, KbdGroup } from "@/components/ui/kbd";

/*
 * App-wide keyboard shortcuts and their help. Chosen not to take a key the
 * browser or the OS needs: ⌘/Ctrl+B and ⌘/Ctrl+K are what web apps use for
 * a sidebar and search, ⌘/Ctrl+Alt+N (new chat) and ⌘/Ctrl+/ (this help)
 * have no browser meaning, and "/" and Escape only act outside text fields
 * and dialogs.
 */

function subscribeNothing() {
  return () => undefined;
}

/** Mac keyboards say ⌘ and ⌥; others Ctrl and Alt. */
export function useIsMac(): boolean {
  return useSyncExternalStore(
    subscribeNothing,
    () => /Mac|iPhone|iPad/.test(navigator.platform || navigator.userAgent),
    () => false,
  );
}

export interface ShortcutHandlers {
  onNewChat: () => void;
  onSearch: () => void;
  onHelp: () => void;
}

function isNewChat(event: KeyboardEvent): boolean {
  if (event.metaKey && event.altKey) {
    // ⌥ changes the character on a Mac keyboard; the key's position doesn't.
    return event.code === "KeyN";
  }
  // AltGr (Ctrl+Alt) letters like "ń" are typing, not a shortcut.
  return event.ctrlKey && event.altKey && event.key.toLowerCase() === "n";
}

export function useAppShortcuts(handlers: ShortcutHandlers) {
  const onKeyDown = useEffectEvent((event: KeyboardEvent) => {
    if (event.defaultPrevented || event.isComposing || event.repeat) {
      return;
    }
    const mod = event.metaKey || event.ctrlKey;
    if (isNewChat(event)) {
      event.preventDefault();
      handlers.onNewChat();
    } else if (
      mod &&
      !event.altKey &&
      !event.shiftKey &&
      event.key.toLowerCase() === "k"
    ) {
      event.preventDefault();
      handlers.onSearch();
    } else if (mod && !event.altKey && event.key === "/") {
      event.preventDefault();
      handlers.onHelp();
    }
  });
  useEffect(() => {
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, []);
}

/** Key names stay as printed on the keys; `id` names the message. */
function shortcutList(mac: boolean) {
  const mod = mac ? "⌘" : "Ctrl";
  const alt = mac ? "⌥" : "Alt";
  return [
    { id: "newChat", keys: [mod, alt, "N"] },
    { id: "search", keys: [mod, "K"] },
    { id: "toggleSidebar", keys: [mod, "B"] },
    { id: "focusComposer", keys: ["/"] },
    { id: "stop", keys: ["Esc"] },
    { id: "send", keys: ["Enter"] },
    { id: "newLine", keys: ["Shift", "Enter"] },
    { id: "help", keys: [mod, "/"] },
  ] as const;
}

export function ShortcutsDialog({
  open,
  onOpenChange,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
}) {
  const t = useTranslations("shell.shortcuts");
  const mac = useIsMac();
  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent size="sm">
        <DialogHeader>
          <DialogTitle>{t("title")}</DialogTitle>
          <DialogDescription>{t("description")}</DialogDescription>
        </DialogHeader>
        <DialogBody>
          <dl className="flex flex-col">
            {shortcutList(mac).map((shortcut) => (
              <div
                key={shortcut.id}
                className="flex min-h-10 items-center justify-between gap-4 border-b border-separator/60 last:border-b-0"
              >
                <dt className="text-sm text-foreground">
                  {t(`items.${shortcut.id}`)}
                </dt>
                <dd>
                  <KbdGroup>
                    {shortcut.keys.map((key) => (
                      <Kbd key={key}>{key}</Kbd>
                    ))}
                  </KbdGroup>
                </dd>
              </div>
            ))}
          </dl>
        </DialogBody>
      </DialogContent>
    </Dialog>
  );
}
