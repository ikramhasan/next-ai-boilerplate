"use client";

import {
  ArrowLeftIcon,
  ChartColumnIcon,
  ChevronsUpDownIcon,
  LayoutDashboardIcon,
  LogOutIcon,
  MonitorIcon,
  MoonIcon,
  ScrollTextIcon,
  SettingsIcon,
  ShieldIcon,
  SunIcon,
  UsersIcon,
} from "lucide-react";
import type { Route } from "next";
import Link from "next/link";
import { usePathname } from "next/navigation";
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
  Sidebar,
  SidebarContent,
  SidebarFooter,
  SidebarGroup,
  SidebarGroupContent,
  SidebarHeader,
  SidebarInset,
  SidebarMenu,
  SidebarMenuButton,
  SidebarMenuItem,
  SidebarProvider,
  SidebarRail,
  SidebarTrigger,
  useSidebar,
} from "@/components/ui/sidebar";
import { Spinner } from "@/components/ui/spinner";
import { useTheme } from "@/hooks/use-theme";
import { signOut } from "@/lib/auth/actions";
import { SIGN_IN_PATH } from "@/lib/auth/config";
import { isTheme } from "@/lib/theme";
import { AdminShellMarker } from "./admin-fallback";
import { initialsOf } from "./admin-format";

/*
 * The admin area's frame: its own sidebar (Overview, Users, Usage, Audit
 * log, Settings), a way back to the chat, and the signed-in admin with the
 * theme and sign-out. Same look as the app shell: an icon rail when
 * collapsed on desktop (the collapsed state shares the app's cookie), a
 * sheet on phones opened from each page's header. Rendered only by the
 * admin layout's gate, for an admin, so none of this reaches anyone else.
 */

export interface AdminShellUser {
  name: string;
  email: string;
  image: string | null;
}

const NAV: { href: Route; label: string; icon: typeof UsersIcon }[] = [
  { href: "/admin", label: "Overview", icon: LayoutDashboardIcon },
  { href: "/admin/users", label: "Users", icon: UsersIcon },
  { href: "/admin/usage", label: "Usage", icon: ChartColumnIcon },
  { href: "/admin/audit", label: "Audit log", icon: ScrollTextIcon },
  { href: "/admin/settings", label: "Settings", icon: SettingsIcon },
];

/** The nav entry for a path: `/admin` exactly, the others by prefix. */
function activeAdminHref(pathname: string): string | null {
  if (pathname === "/admin") {
    return "/admin";
  }
  return (
    NAV.find(
      (item) =>
        item.href !== "/admin" &&
        (pathname === item.href || pathname.startsWith(`${item.href}/`)),
    )?.href ?? null
  );
}

const THEMES = [
  { value: "light", label: "Light", Icon: SunIcon },
  { value: "dark", label: "Dark", Icon: MoonIcon },
  { value: "system", label: "System", Icon: MonitorIcon },
] as const;

async function signOutEverywhere() {
  try {
    await signOut();
  } finally {
    // A full load: nothing of the admin area stays in the router cache.
    window.location.replace(SIGN_IN_PATH);
  }
}

export function AdminShell({
  user,
  defaultOpen = true,
  activeHref,
  onSignOut = signOutEverywhere,
  prefetch,
  children,
}: {
  user: AdminShellUser;
  /** Stories pass a no-op. */
  onSignOut?: () => Promise<void>;
  /**
   * Stories pass `false`: whoever looks at the storyboard is not
   * necessarily an admin, and to anyone else the admin pages are a 404.
   */
  prefetch?: boolean;
  /** From the `sidebar_state` cookie (read by the layout, per request). */
  defaultOpen?: boolean;
  /** Overrides the current path (stories). */
  activeHref?: string;
  children: ReactNode;
}) {
  return (
    <AdminShellMarker>
      <SidebarProvider defaultOpen={defaultOpen}>
        <AdminSidebar
          user={user}
          activeHref={activeHref}
          onSignOut={onSignOut}
          prefetch={prefetch}
        />
        <SidebarInset className="min-h-dvh">{children}</SidebarInset>
      </SidebarProvider>
    </AdminShellMarker>
  );
}

function AdminSidebar({
  user,
  activeHref,
  onSignOut,
  prefetch,
}: {
  user: AdminShellUser;
  activeHref?: string;
  onSignOut: () => Promise<void>;
  prefetch?: boolean;
}) {
  const pathname = usePathname();
  const active = activeHref ?? activeAdminHref(pathname);
  const { isMobile, setOpenMobile } = useSidebar();
  const closeOnPhone = () => {
    if (isMobile) {
      setOpenMobile(false);
    }
  };
  return (
    <Sidebar collapsible="icon">
      <SidebarHeader className="gap-1 pt-[max(env(safe-area-inset-top),1rem)]">
        <div className="flex h-9 items-center justify-between gap-2 ps-2 group-data-[collapsible=icon]:justify-center group-data-[collapsible=icon]:ps-0">
          <Link
            href="/admin"
            prefetch={prefetch}
            onNavigate={closeOnPhone}
            className="flex min-w-0 items-center gap-2 rounded-lg text-sm font-semibold outline-none focus-visible:focus-ring group-data-[collapsible=icon]:hidden"
          >
            <span className="flex size-6 shrink-0 items-center justify-center rounded-lg bg-foreground text-background">
              <ShieldIcon className="size-3.5" aria-hidden="true" />
            </span>
            <span className="truncate">Admin</span>
          </Link>
          <SidebarTrigger
            className="max-md:hidden"
            aria-label="Toggle sidebar"
          />
        </div>
      </SidebarHeader>
      <SidebarContent>
        <SidebarGroup>
          <SidebarGroupContent>
            <nav aria-label="Admin">
              <SidebarMenu>
                {NAV.map(({ href, label, icon: Icon }) => (
                  <SidebarMenuItem key={href}>
                    <SidebarMenuButton
                      isActive={active === href}
                      tooltip={label}
                      render={
                        <Link
                          href={href}
                          prefetch={prefetch}
                          onNavigate={closeOnPhone}
                          aria-current={active === href ? "page" : undefined}
                        />
                      }
                    >
                      <Icon />
                      <span>{label}</span>
                    </SidebarMenuButton>
                  </SidebarMenuItem>
                ))}
              </SidebarMenu>
            </nav>
          </SidebarGroupContent>
        </SidebarGroup>
      </SidebarContent>
      <SidebarFooter className="gap-1 pb-[max(env(safe-area-inset-bottom),1rem)]">
        <SidebarMenu>
          <SidebarMenuItem>
            <SidebarMenuButton
              tooltip="Back to chat"
              render={<Link href="/" onNavigate={closeOnPhone} />}
            >
              <ArrowLeftIcon />
              <span>Back to chat</span>
            </SidebarMenuButton>
          </SidebarMenuItem>
        </SidebarMenu>
        <AdminAccountMenu user={user} onSignOut={onSignOut} />
      </SidebarFooter>
      <SidebarRail />
    </Sidebar>
  );
}

function AdminAccountMenu({
  user,
  onSignOut,
}: {
  user: AdminShellUser;
  onSignOut: () => Promise<void>;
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
                aria-label={`Signed in as ${user.name}`}
                className="px-1.5 group-data-[collapsible=icon]:size-9!"
              />
            }
          >
            <Avatar size="sm" className="shrink-0">
              {user.image ? <AvatarImage src={user.image} alt="" /> : null}
              <AvatarFallback>
                {initialsOf(user.name, user.email)}
              </AvatarFallback>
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
            <DropdownMenuItem render={<Link href="/" />}>
              <ArrowLeftIcon />
              Back to chat
            </DropdownMenuItem>
            <DropdownMenuItem render={<Link href="/settings/security" />}>
              <SettingsIcon />
              Your account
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
