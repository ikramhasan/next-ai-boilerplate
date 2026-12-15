"use client";

import { SearchIcon, SparklesIcon, SquarePenIcon } from "lucide-react";
import { useTranslations } from "next-intl";
import type { ReactNode } from "react";
import { Kbd, KbdGroup } from "@/components/ui/kbd";
import {
  Sidebar,
  SidebarContent,
  SidebarFooter,
  SidebarHeader,
  SidebarMenu,
  SidebarMenuButton,
  SidebarMenuItem,
  SidebarRail,
  SidebarTrigger,
} from "@/components/ui/sidebar";
import { siteConfig } from "@/config/site";
import { Link } from "@/i18n/navigation";
import { useIsMac } from "./shortcuts";
import { SidebarStateScript } from "./sidebar-state";

/*
 * The app's sidebar: the brand and the collapse button, "New chat" and
 * "Search", the conversation list, the credit meter and the account menu. On desktop it
 * collapses to an icon rail (the list hides, the actions stay as icons with
 * tooltips, the credit meter as a ring); on phones it is a sheet.
 * Presentational: the list, the credit meter and the account menu come in
 * as slots.
 */

export function AppSidebar({
  list,
  credits,
  account,
  onNewChat,
  onSearch,
}: {
  list: ReactNode;
  credits?: ReactNode;
  account: ReactNode;
  onNewChat: () => void;
  onSearch: () => void;
}) {
  const t = useTranslations("shell.sidebar");
  const mac = useIsMac();
  const mod = mac ? "⌘" : "Ctrl";
  return (
    <Sidebar collapsible="icon">
      <SidebarStateScript collapsible="icon" />
      <SidebarHeader className="gap-1 pt-[max(env(safe-area-inset-top),1rem)]">
        <div className="flex h-9 items-center justify-between gap-2 ps-2 group-data-[collapsible=icon]:justify-center group-data-[collapsible=icon]:ps-0">
          <Link
            href="/"
            className="flex min-w-0 items-center gap-2 rounded-lg text-sm font-semibold outline-none focus-visible:focus-ring group-data-[collapsible=icon]:hidden"
            onClick={(event) => {
              event.preventDefault();
              onNewChat();
            }}
          >
            <span className="flex size-6 shrink-0 items-center justify-center rounded-lg bg-primary text-primary-foreground">
              <SparklesIcon className="size-3.5" aria-hidden="true" />
            </span>
            <span className="truncate">{siteConfig.name}</span>
          </Link>
          <SidebarTrigger className="max-md:hidden" aria-label={t("toggle")} />
        </div>
        <SidebarMenu>
          <SidebarMenuItem>
            <SidebarMenuButton tooltip={t("newChat")} onClick={onNewChat}>
              <SquarePenIcon />
              <span>{t("newChat")}</span>
              <KbdGroup className="ms-auto max-md:hidden" aria-hidden="true">
                <Kbd variant="light" className="h-5 px-1 text-xs">
                  {mod}
                </Kbd>
                <Kbd variant="light" className="h-5 px-1 text-xs">
                  {mac ? "⌥" : "Alt"}
                </Kbd>
                <Kbd variant="light" className="h-5 px-1 text-xs">
                  N
                </Kbd>
              </KbdGroup>
            </SidebarMenuButton>
          </SidebarMenuItem>
          <SidebarMenuItem>
            <SidebarMenuButton tooltip={t("search")} onClick={onSearch}>
              <SearchIcon />
              <span>{t("search")}</span>
              <KbdGroup className="ms-auto max-md:hidden" aria-hidden="true">
                <Kbd variant="light" className="h-5 px-1 text-xs">
                  {mod}
                </Kbd>
                <Kbd variant="light" className="h-5 px-1 text-xs">
                  K
                </Kbd>
              </KbdGroup>
            </SidebarMenuButton>
          </SidebarMenuItem>
        </SidebarMenu>
      </SidebarHeader>
      <SidebarContent className="pb-2 group-data-[collapsible=icon]:invisible">
        {list}
      </SidebarContent>
      <SidebarFooter className="gap-2 pb-[max(env(safe-area-inset-bottom),1rem)]">
        {credits}
        {account}
      </SidebarFooter>
      <SidebarRail />
    </Sidebar>
  );
}
