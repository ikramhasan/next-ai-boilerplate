"use client";

import { SquarePenIcon } from "lucide-react";
import { useTranslations } from "next-intl";
import type { ReactNode } from "react";
import { Button } from "@/components/ui/button";
import { SidebarTrigger } from "@/components/ui/sidebar";
import { useAnnouncementSlot } from "./announcement-banner";

/*
 * The slim bar above a page in the app shell: the sidebar button (phones
 * only; on desktop the sidebar has its own), the page title, and on phones
 * a new-chat button where the thumb expects it. Pads for the notch. Below
 * the bar, the app's live announcement, if any (`announcement-banner.tsx`).
 */
export function AppHeader({
  title,
  onNewChat,
  actions,
}: {
  title: ReactNode;
  onNewChat?: () => void;
  actions?: ReactNode;
}) {
  const t = useTranslations("shell.header");
  const announcement = useAnnouncementSlot();
  return (
    <header className="sticky top-0 z-20 shrink-0 bg-background/85 pt-[env(safe-area-inset-top)] backdrop-blur-md supports-[backdrop-filter]:bg-background/70">
      <div className="flex h-12 items-center gap-1 px-2 md:px-4">
        <SidebarTrigger className="md:hidden" aria-label={t("openSidebar")} />
        <div className="min-w-0 flex-1 truncate px-1 text-sm font-medium text-foreground">
          {title}
        </div>
        {actions}
        {onNewChat ? (
          <Button
            variant="ghost"
            size="icon-sm"
            aria-label={t("newChat")}
            onClick={onNewChat}
            className="md:hidden"
          >
            <SquarePenIcon />
          </Button>
        ) : null}
      </div>
      {announcement}
    </header>
  );
}
