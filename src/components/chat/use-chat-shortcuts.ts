"use client";

import { useEffect, useEffectEvent } from "react";

/*
 * The conversation's own keys: Escape stops an answer that is being
 * written, and "/" (outside a text field) puts the cursor in the composer.
 * Neither is a browser or OS shortcut. Escape inside an open dialog, menu
 * or popover closes that instead.
 */

function inTextField(target: EventTarget | null): boolean {
  return (
    target instanceof HTMLElement &&
    (target.isContentEditable ||
      target.closest("input, textarea, select, [contenteditable]") !== null)
  );
}

function overlayOpen(): boolean {
  return (
    document.querySelector(
      '[role="dialog"], [role="alertdialog"], [role="menu"], [role="listbox"], [data-slot="popover-content"]',
    ) !== null
  );
}

export function useChatShortcuts({
  onStop,
  focusComposer,
}: {
  onStop?: () => void;
  focusComposer: () => void;
}) {
  const onKeyDown = useEffectEvent((event: KeyboardEvent) => {
    if (event.defaultPrevented || event.isComposing) {
      return;
    }
    if (event.key === "Escape" && onStop && !overlayOpen()) {
      event.preventDefault();
      onStop();
      return;
    }
    const plain = !(event.metaKey || event.ctrlKey || event.altKey);
    if (event.key === "/" && plain && !inTextField(event.target)) {
      event.preventDefault();
      focusComposer();
    }
  });

  useEffect(() => {
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, []);
}
