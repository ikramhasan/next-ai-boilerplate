"use client";

import {
  ArrowLeftIcon,
  BanknoteIcon,
  ChartColumnIcon,
  ChevronsUpDownIcon,
  FlagIcon,
  GiftIcon,
  HandshakeIcon,
  LayoutDashboardIcon,
  LogOutIcon,
  MessageSquareHeartIcon,
  MonitorIcon,
  MoonIcon,
  ScrollTextIcon,
  SettingsIcon,
  ShieldIcon,
  SunIcon,
  UserRoundPlusIcon,
  UsersIcon,
} from "lucide-react";
import { usePathname } from "next/navigation";
import { useTranslations } from "next-intl";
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
  SidebarMenuBadge,
  SidebarMenuButton,
  SidebarMenuItem,
  SidebarProvider,
  SidebarRail,
  SidebarTrigger,
  useSidebar,
} from "@/components/ui/sidebar";
import { Spinner } from "@/components/ui/spinner";
import { useTheme } from "@/hooks/use-theme";
import type { AppHref } from "@/i18n/navigation";
import { Link } from "@/i18n/navigation";
import { signOut } from "@/lib/auth/actions";
import { SIGN_IN_PATH } from "@/lib/auth/config";
import { wipeDevice } from "@/lib/sync/client/wipe";
import { isTheme } from "@/lib/theme";
import { AdminShellMarker } from "./admin-fallback";
import { initialsOf } from "./admin-format";
import { useAdminFormat } from "./use-admin-format";

/*
 * The admin area's frame: its own sidebar (Overview, Users, Usage,
 * Revenue and Referrals when paid plans are on, Feedback, Reports, Waitlist, Audit log,
 * Settings), a way back to the chat, and the
 * signed-in admin with the theme and sign-out. Same look as the app shell: an icon rail when
 * collapsed on desktop (the collapsed state shares the app's cookie), a
 * sheet on phones opened from each page's header. Rendered only by the
 * admin layout's gate, for an admin, so none of this reaches anyone else.
 */

export interface AdminShellUser {
  name: string;
  email: string;
  image: string | null;
}

const NAV = [
  { href: "/admin", label: "overview", icon: LayoutDashboardIcon },
  { href: "/admin/users", label: "users", icon: UsersIcon },
  { href: "/admin/usage", label: "usage", icon: ChartColumnIcon },
  { href: "/admin/revenue", label: "revenue", icon: BanknoteIcon },
  { href: "/admin/referrals", label: "referrals", icon: HandshakeIcon },
  { href: "/admin/gifts", label: "gifts", icon: GiftIcon },
  { href: "/admin/feedback", label: "feedback", icon: MessageSquareHeartIcon },
  { href: "/admin/reports", label: "reports", icon: FlagIcon },
  { href: "/admin/waitlist", label: "waitlist", icon: UserRoundPlusIcon },
  { href: "/admin/audit", label: "audit", icon: ScrollTextIcon },
  { href: "/admin/settings", label: "settings", icon: SettingsIcon },
] as const satisfies readonly {
  href: AppHref;
  /** `admin.shell.nav.<label>`. */
  label: string;
  icon: typeof UsersIcon;
}[];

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
  { value: "light", Icon: SunIcon },
  { value: "dark", Icon: MoonIcon },
  { value: "system", Icon: MonitorIcon },
] as const;

async function signOutEverywhere() {
  try {
    // Nothing of this account stays on the device (the app's replica).
    await wipeDevice();
    await signOut();
  } finally {
    // A full load: nothing of the admin area stays in the router cache.
    window.location.replace(SIGN_IN_PATH);
  }
}

export function AdminShell({
  user,
  billing = false,
  openReports = 0,
  defaultOpen = true,
  activeHref,
  onSignOut = signOutEverywhere,
  prefetch,
  children,
}: {
  user: AdminShellUser;
  /** Paid plans are on (`billingEnabled`): the Revenue and Referrals pages exist. */
  billing?: boolean;
  /** Reported links waiting for a decision. */
  openReports?: number;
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
          billing={billing}
          openReports={openReports}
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
  billing,
  openReports,
  activeHref,
  onSignOut,
  prefetch,
}: {
  user: AdminShellUser;
  billing: boolean;
  openReports: number;
  activeHref?: string;
  onSignOut: () => Promise<void>;
  prefetch?: boolean;
}) {
  const t = useTranslations("admin.shell");
  const format = useAdminFormat();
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
            <span className="truncate">{t("title")}</span>
          </Link>
          <SidebarTrigger
            className="max-md:hidden"
            aria-label={t("toggleSidebar")}
          />
        </div>
      </SidebarHeader>
      <SidebarContent>
        <SidebarGroup>
          <SidebarGroupContent>
            <nav aria-label={t("title")}>
              <SidebarMenu>
                {NAV.filter(
                  (item) =>
                    billing ||
                    !(
                      item.href === "/admin/revenue" ||
                      item.href === "/admin/referrals"
                    ),
                ).map(({ href, label, icon: Icon }) => (
                  <SidebarMenuItem key={href}>
                    <SidebarMenuButton
                      isActive={active === href}
                      tooltip={t(`nav.${label}`)}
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
                      <span>{t(`nav.${label}`)}</span>
                    </SidebarMenuButton>
                    {label === "reports" && openReports > 0 ? (
                      <SidebarMenuBadge>
                        <span aria-hidden="true">
                          {format.count(openReports)}
                        </span>
                        <span className="sr-only">
                          {t("reportsWaiting", { count: openReports })}
                        </span>
                      </SidebarMenuBadge>
                    ) : null}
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
              tooltip={t("backToChat")}
              render={<Link href="/" onNavigate={closeOnPhone} />}
            >
              <ArrowLeftIcon />
              <span>{t("backToChat")}</span>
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
  const t = useTranslations("admin.shell");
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
                // Not a plain text: that would be its name when collapsed.
                tooltip={{ children: user.name }}
                className="px-1.5 group-data-[collapsible=icon]:size-9!"
              />
            }
          >
            {/* One slot: the collapsed rail shows only the first. */}
            <span className="relative flex shrink-0">
              <span className="sr-only">
                {t("signedInAs", { name: user.name })}
              </span>
              <Avatar size="sm" className="shrink-0" aria-hidden="true">
                {user.image ? <AvatarImage src={user.image} alt="" /> : null}
                <AvatarFallback>
                  {initialsOf(user.name, user.email)}
                </AvatarFallback>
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
            <DropdownMenuItem render={<Link href="/" />}>
              <ArrowLeftIcon />
              {t("backToChat")}
            </DropdownMenuItem>
            <DropdownMenuItem render={<Link href="/settings/security" />}>
              <SettingsIcon />
              {t("yourAccount")}
            </DropdownMenuItem>
            <DropdownMenuSub>
              <DropdownMenuSubTrigger>
                <SunIcon className="dark:hidden" />
                <MoonIcon className="hidden dark:block" />
                {t("theme")}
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
                      {t(`themes.${value}`)}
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
