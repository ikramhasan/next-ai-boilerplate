"use client";

import {
  ArchiveIcon,
  ChevronsUpDownIcon,
  KeyboardIcon,
  LogOutIcon,
  MonitorIcon,
  MoonIcon,
  SettingsIcon,
  SunIcon,
} from "lucide-react";
import Link from "next/link";
import { type ReactNode, useState } from "react";
import { Avatar, AvatarFallback, AvatarImage } from "@/components/ui/avatar";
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
import { useTheme } from "@/hooks/use-theme";
import { isTheme } from "@/lib/theme";

/*
 * The account menu at the foot of the sidebar: avatar and name, then
 * settings, the admin items (`adminItems`: only an admin's server render
 * passes them, so neither their labels nor their links are in anyone
 * else's page or JavaScript), archived chats, keyboard shortcuts, the theme
 * and sign out. Signing out reloads the page fully, so nothing of the
 * account stays in the router's cache.
 */

export interface UserMenuUser {
  name: string;
  email: string;
  image: string | null;
}

const THEMES = [
  { value: "light", label: "Light", Icon: SunIcon },
  { value: "dark", label: "Dark", Icon: MoonIcon },
  { value: "system", label: "System", Icon: MonitorIcon },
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
  onNavigate,
  adminItems,
}: {
  user: UserMenuUser;
  /** Admin-only entries, rendered by the server for admins only. */
  adminItems?: ReactNode;
  onSignOut: () => Promise<void>;
  onShowArchived: () => void;
  onShowShortcuts: () => void;
  onNavigate?: () => void;
}) {
  const { theme, setTheme } = useTheme();
  const [signingOut, setSigningOut] = useState(false);
  return (
    <SidebarMenu>
      <SidebarMenuItem>
        <DropdownMenu>
          <DropdownMenuTrigger
            render={
              <SidebarMenuButton
                size="lg"
                tooltip={user.name}
                aria-label={`Account: ${user.name}`}
                className="px-1.5 group-data-[collapsible=icon]:size-9!"
              />
            }
          >
            <Avatar size="sm" className="shrink-0">
              {user.image ? <AvatarImage src={user.image} alt="" /> : null}
              <AvatarFallback>{initialsOf(user.name)}</AvatarFallback>
            </Avatar>
            <span className="grid min-w-0 flex-1 text-start leading-tight">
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
              Settings
            </DropdownMenuItem>
            {adminItems ? (
              // Closes the phone sidebar like the other links (`onNavigate`).
              <DropdownMenuGroup onClick={onNavigate}>
                {adminItems}
              </DropdownMenuGroup>
            ) : null}
            <DropdownMenuItem onClick={onShowArchived}>
              <ArchiveIcon />
              Archived chats
            </DropdownMenuItem>
            <DropdownMenuItem onClick={onShowShortcuts}>
              <KeyboardIcon />
              Keyboard shortcuts
            </DropdownMenuItem>
            <DropdownMenuSub>
              <DropdownMenuSubTrigger>
                <SunIcon className="dark:hidden" />
                <MoonIcon className="hidden dark:block" />
                Theme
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
                  {THEMES.map(({ value, label, Icon }) => (
                    <DropdownMenuRadioItem key={value} value={value}>
                      <Icon />
                      {label}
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
              Sign out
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
