"use client";

import {
  ArchiveIcon,
  ChevronsUpDownIcon,
  KeyboardIcon,
  LanguagesIcon,
  LogOutIcon,
  MonitorIcon,
  MoonIcon,
  SettingsIcon,
  SunIcon,
  UsersIcon,
} from "lucide-react";
import { useTranslations } from "next-intl";
import { type ReactNode, useEffect, useState } from "react";
import { useChangeLocale } from "@/components/language-menu";
import {
  Avatar,
  AvatarBadge,
  AvatarFallback,
  AvatarImage,
} from "@/components/ui/avatar";
import { Badge } from "@/components/ui/badge";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuGroup,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuRadioGroup,
  DropdownMenuRadioItem,
  DropdownMenuSeparator,
  DropdownMenuSub,
  DropdownMenuSubContent,
  DropdownMenuSubTrigger,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import {
  SidebarMenu,
  SidebarMenuButton,
  SidebarMenuItem,
} from "@/components/ui/sidebar";
import { Skeleton } from "@/components/ui/skeleton";
import { Spinner } from "@/components/ui/spinner";
import { toast } from "@/components/ui/toast";
import { useTheme } from "@/hooks/use-theme";
import { isLocale, LOCALE_NAMES, LOCALES } from "@/i18n/config";
import { Link } from "@/i18n/navigation";
import { isTheme } from "@/lib/theme";

/*
 * The account menu at the foot of the sidebar: avatar and name, then
 * settings, the admin items (`adminItems`: only an admin's server render
 * passes them, so neither their labels nor their links are in anyone
 * else's page or JavaScript), chats shared with me (with a count of unopened
 * ones, also a dot on the avatar), archived chats, keyboard shortcuts, the
 * theme, the language (each in its own name; saved to the account, then the
 * page reloads in it) and sign out. Signing out reloads the page fully, so nothing of the
 * account stays in the router's cache.
 */

export interface UserMenuUser {
  name: string;
  email: string;
  image: string | null;
}

const THEMES = [
  { value: "light", Icon: SunIcon },
  { value: "dark", Icon: MoonIcon },
  { value: "system", Icon: MonitorIcon },
] as const;

function initialsOf(name: string): string {
  return (
    name
      .trim()
      .split(/\s+/)
      .slice(0, 2)
      .map((part) => part[0] ?? "")
      .join("")
      .toUpperCase() || "?"
  );
}

export function UserMenu({
  user,
  onSignOut,
  onShowArchived,
  onShowShortcuts,
  sharedWithMeNew = 0,
  onNavigate,
  items,
  adminItems,
}: {
  user: UserMenuUser;
  /**
   * Entries the server decides per request (Connections, when
   * configured), under Settings.
   */
  items?: ReactNode;
  /** Admin-only entries, rendered by the server for admins only. */
  adminItems?: ReactNode;
  onSignOut: () => Promise<void>;
  onShowArchived: () => void;
  onShowShortcuts: () => void;
  /** Chats shared with the user that they have not opened. */
  sharedWithMeNew?: number;
  onNavigate?: () => void;
}) {
  const t = useTranslations("shell.userMenu");
  const tTheme = useTranslations("shell.theme");
  const { theme, setTheme } = useTheme();
  const tLanguage = useTranslations("common.language");
  const language = useChangeLocale();
  const languageFailed = language.failed;
  useEffect(() => {
    if (languageFailed) {
      toast.add({ title: tLanguage("failed"), type: "error" });
    }
  }, [languageFailed, tLanguage]);
  const [signingOut, setSigningOut] = useState(false);
  const badge = sharedWithMeNew > 0;
  return (
    <SidebarMenu>
      <SidebarMenuItem>
        <DropdownMenu>
          <DropdownMenuTrigger
            render={
              <SidebarMenuButton
                size="lg"
                // Not a plain text: that would be its name when collapsed.
                tooltip={{ children: user.name }}
                className="px-1.5 group-data-[collapsible=icon]:size-9!"
              />
            }
          >
            {/* One slot: the collapsed rail shows only the first. */}
            <span className="relative flex shrink-0">
              <span className="sr-only">
                {badge
                  ? t("accountWithNew", {
                      name: user.name,
                      count: sharedWithMeNew,
                    })
                  : t("account", { name: user.name })}
              </span>
              <Avatar size="sm" className="shrink-0" aria-hidden="true">
                {user.image ? <AvatarImage src={user.image} alt="" /> : null}
                <AvatarFallback>{initialsOf(user.name)}</AvatarFallback>
                {badge ? (
                  <AvatarBadge
                    data-slot="shared-with-me-dot"
                    aria-hidden="true"
                    placement="top-right"
                    size="sm"
                    color="accent"
                    className="min-h-2.5 min-w-2.5 translate-x-0 translate-y-0 border-2 border-sidebar"
                  />
                ) : null}
              </Avatar>
            </span>
            <span
              aria-hidden="true"
              className="grid min-w-0 flex-1 text-start leading-tight"
            >
              <span className="truncate text-sm font-medium">{user.name}</span>
              <span className="truncate text-xs text-muted-foreground">
                {user.email}
              </span>
            </span>
            <ChevronsUpDownIcon className="ms-auto size-4 text-muted-foreground" />
          </DropdownMenuTrigger>
          <DropdownMenuContent
            side="top"
            align="start"
            className="w-(--anchor-width) min-w-60"
          >
            <DropdownMenuGroup>
              <DropdownMenuLabel className="truncate">
                {user.email}
              </DropdownMenuLabel>
            </DropdownMenuGroup>
            <DropdownMenuItem
              render={<Link href="/settings" onNavigate={onNavigate} />}
            >
              <SettingsIcon />
              {t("settings")}
            </DropdownMenuItem>
            {items ? (
              <DropdownMenuGroup onClick={onNavigate}>
                {items}
              </DropdownMenuGroup>
            ) : null}
            {adminItems ? (
              // Closes the phone sidebar like the other links (`onNavigate`).
              <DropdownMenuGroup onClick={onNavigate}>
                {adminItems}
              </DropdownMenuGroup>
            ) : null}
            <DropdownMenuItem
              render={<Link href="/shared" onNavigate={onNavigate} />}
            >
              <UsersIcon />
              {t("sharedWithMe")}
              {badge ? (
                <Badge
                  variant="soft"
                  color="accent"
                  size="sm"
                  className="ms-auto tabular-nums"
                >
                  <span aria-hidden="true">
                    {sharedWithMeNew > 9
                      ? t("newBadgeOverflow", { max: 9 })
                      : t("newBadge", { count: sharedWithMeNew })}
                  </span>
                  <span className="sr-only">
                    {t("newCount", { count: sharedWithMeNew })}
                  </span>
                </Badge>
              ) : null}
            </DropdownMenuItem>
            <DropdownMenuItem onClick={onShowArchived}>
              <ArchiveIcon />
              {t("archived")}
            </DropdownMenuItem>
            <DropdownMenuItem onClick={onShowShortcuts}>
              <KeyboardIcon />
              {t("shortcuts")}
            </DropdownMenuItem>
            <DropdownMenuSub>
              <DropdownMenuSubTrigger>
                <SunIcon className="dark:hidden" />
                <MoonIcon className="hidden dark:block" />
                {tTheme("label")}
              </DropdownMenuSubTrigger>
              <DropdownMenuSubContent>
                <DropdownMenuRadioGroup
                  value={theme}
                  onValueChange={(value) => {
                    if (isTheme(value)) {
                      setTheme(value);
                    }
                  }}
                >
                  {THEMES.map(({ value, Icon }) => (
                    <DropdownMenuRadioItem key={value} value={value}>
                      <Icon />
                      {tTheme(value)}
                    </DropdownMenuRadioItem>
                  ))}
                </DropdownMenuRadioGroup>
              </DropdownMenuSubContent>
            </DropdownMenuSub>
            <DropdownMenuSub>
              <DropdownMenuSubTrigger disabled={language.pending}>
                {language.pending ? <Spinner size="sm" /> : <LanguagesIcon />}
                {t("language")}
              </DropdownMenuSubTrigger>
              <DropdownMenuSubContent>
                <DropdownMenuRadioGroup
                  value={language.locale}
                  onValueChange={(value) => {
                    if (isLocale(value)) {
                      language.change(value);
                    }
                  }}
                >
                  {LOCALES.map((value) => (
                    <DropdownMenuRadioItem
                      key={value}
                      value={value}
                      lang={value}
                      disabled={language.pending}
                    >
                      {LOCALE_NAMES[value]}
                    </DropdownMenuRadioItem>
                  ))}
                </DropdownMenuRadioGroup>
              </DropdownMenuSubContent>
            </DropdownMenuSub>
            <DropdownMenuSeparator />
            <DropdownMenuItem
              closeOnClick={false}
              disabled={signingOut}
              onClick={() => {
                setSigningOut(true);
                onSignOut().catch(() => setSigningOut(false));
              }}
            >
              {signingOut ? <Spinner size="sm" /> : <LogOutIcon />}
              {t("signOut")}
            </DropdownMenuItem>
          </DropdownMenuContent>
        </DropdownMenu>
      </SidebarMenuItem>
    </SidebarMenu>
  );
}

/** The account row while the session loads: same height, no layout shift. */
export function UserMenuSkeleton() {
  return (
    <div className="flex h-12 items-center gap-3 px-1.5" aria-hidden="true">
      <Skeleton className="size-8 shrink-0 rounded-full" />
      <div className="flex flex-1 flex-col gap-1.5 group-data-[collapsible=icon]:hidden">
        <Skeleton className="h-3.5 w-24" />
        <Skeleton className="h-3 w-32" />
      </div>
    </div>
  );
}
