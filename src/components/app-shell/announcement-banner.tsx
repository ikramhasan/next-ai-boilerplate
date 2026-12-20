"use client";

import { cn } from "cn";
import {
  createContext,
  type ReactNode,
  use,
  useRef,
  useState,
  useSyncExternalStore,
} from "react";
import { dismissAnnouncementAction } from "@/lib/announcements/actions";
import type { AnnouncementView } from "@/lib/announcements/types";
import { AnnouncementBar } from "./announcement-bar";

/*
 * The live announcement, a chip just below the header bar of every page in
 * the app shell.
 *
 * The layout renders it on the server (`AppAnnouncement`) and hands it to
 * `AppShell` as a slot, which `AppHeader` shows below its bar: inside the
 * sticky header, so it stays in view while the page scrolls, and in the flow,
 * so it never covers the page (the full-height chat shrinks to fit). Pages
 * mount their own header, so which announcements
 * this tab has closed lives in a module store, not in component state: the
 * banner stays closed across client navigations, whose layout payload is
 * not refetched. The server records the dismissal for the account.
 */

const dismissed = new Set<string>();
const listeners = new Set<() => void>();
let version = 0;

function subscribe(listener: () => void) {
  listeners.add(listener);
  return () => listeners.delete(listener);
}

function getVersion() {
  return version;
}

function dismiss(id: string) {
  dismissed.add(id);
  version += 1;
  for (const listener of listeners) {
    listener();
  }
  // Hidden either way; a failed save shows it again on the next load.
  dismissAnnouncementAction({ id }).catch(() => undefined);
}

/** How long the chip takes to fold away (matches `duration-200`). */
const CLOSE_MS = 200;

export function AnnouncementBanner({
  announcement,
}: {
  announcement: AnnouncementView;
}) {
  useSyncExternalStore(subscribe, getVersion, () => 0);
  const [closing, setClosing] = useState(false);
  const root = useRef<HTMLDivElement>(null);
  if (dismissed.has(announcement.id)) {
    return null;
  }
  return (
    // Folds its height away so the page below slides up instead of jumping.
    <div
      ref={root}
      data-closing={closing || undefined}
      className={cn(
        "grid grid-rows-[1fr] transition-[grid-template-rows,opacity] duration-200 ease-out motion-reduce:transition-none",
        "data-closing:grid-rows-[0fr] data-closing:opacity-0",
      )}
    >
      <div className="min-h-0 overflow-hidden">
        <div className="flex justify-center px-3 pt-0.5 pb-2">
          <AnnouncementBar
            text={announcement.text}
            linkUrl={announcement.linkUrl}
            tone={announcement.tone}
            className="max-w-2xl"
            onDismiss={() => {
              if (closing) {
                return;
              }
              setClosing(true);
              keepFocus(root.current);
              setTimeout(() => dismiss(announcement.id), CLOSE_MS);
            }}
          />
        </div>
      </div>
    </div>
  );
}

/**
 * The close button is about to disappear: if it has focus, hand it to the
 * page (`main`) rather than letting it fall to the document.
 */
function keepFocus(container: HTMLElement | null) {
  if (!container?.contains(document.activeElement)) {
    return;
  }
  const main = container.closest("main");
  if (!main) {
    return;
  }
  if (!main.hasAttribute("tabindex")) {
    main.setAttribute("tabindex", "-1");
  }
  main.focus({ preventScroll: true });
}

/** The layout's announcement slot, for `AppHeader`. Absent outside the app. */
export const AnnouncementSlot = createContext<ReactNode>(null);

export function useAnnouncementSlot(): ReactNode {
  return use(AnnouncementSlot);
}
