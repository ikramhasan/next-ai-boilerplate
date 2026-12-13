import {
  BarChart3Icon,
  BellIcon,
  BookOpenIcon,
  ChevronRightIcon,
  ChevronsUpDownIcon,
  CircleHelpIcon,
  FileTextIcon,
  GlobeIcon,
  HomeIcon,
  ListChecksIcon,
  LogOutIcon,
  MoreHorizontalIcon,
  PlusIcon,
  ReceiptTextIcon,
  SearchIcon,
  SettingsIcon,
  UserIcon,
  UsersIcon,
} from "lucide-react";
import type { ComponentProps, ReactNode } from "react";
import type { StoryFile } from "@/components/storyboard/types";
import { Avatar, AvatarFallback } from "@/components/ui/avatar";
import { Button } from "@/components/ui/button";
import {
  Collapsible,
  CollapsibleContent,
  CollapsibleTrigger,
} from "@/components/ui/collapsible";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { Separator } from "@/components/ui/separator";
import {
  Sidebar,
  SidebarContent,
  SidebarFooter,
  SidebarGroup,
  SidebarGroupAction,
  SidebarGroupContent,
  SidebarGroupLabel,
  SidebarHeader,
  SidebarInset,
  SidebarMenu,
  SidebarMenuAction,
  SidebarMenuBadge,
  SidebarMenuButton,
  SidebarMenuItem,
  SidebarMenuSkeleton,
  SidebarMenuSub,
  SidebarMenuSubButton,
  SidebarMenuSubItem,
  SidebarProvider,
  SidebarRail,
  SidebarSeparator,
  SidebarTrigger,
} from "@/components/ui/sidebar";

type SidebarProps = ComponentProps<typeof Sidebar>;

const NAV = [
  { title: "Dashboard", icon: HomeIcon },
  { title: "Orders", icon: ReceiptTextIcon },
  { title: "Tracker", icon: ListChecksIcon, badge: "New" },
  { title: "Analytics", icon: BarChart3Icon },
  { title: "Team", icon: UsersIcon },
  { title: "Settings", icon: SettingsIcon },
] as const;

const ANALYTICS = ["Overview", "Reports", "Conversions"] as const;

const PROJECTS = [
  { title: "Design Engineering", icon: FileTextIcon },
  { title: "Sales & Marketing", icon: GlobeIcon },
  { title: "Travel", icon: BookOpenIcon },
] as const;

// Fragment links keep the stories from navigating away.
function link(props: ComponentProps<"a">) {
  return <a {...props} href="#top" />;
}

function Brand() {
  return (
    <div className="flex items-center gap-3 px-1 py-2">
      <span className="flex size-6 shrink-0 items-center justify-center rounded-md bg-primary font-bold text-primary-foreground text-sm">
        H
      </span>
      <span data-sidebar="label" className="font-semibold text-sm">
        HeroUI
      </span>
    </div>
  );
}

function NewBadge() {
  return (
    <SidebarMenuBadge className="bg-success-soft text-success-soft-foreground">
      New
    </SidebarMenuBadge>
  );
}

function RowActions({ label }: { label: string }) {
  return (
    <DropdownMenu>
      <DropdownMenuTrigger
        render={<SidebarMenuAction showOnHover />}
        aria-label={`More actions for ${label}`}
      >
        <MoreHorizontalIcon />
      </DropdownMenuTrigger>
      <DropdownMenuContent side="right" align="start">
        <DropdownMenuItem>Open in new tab</DropdownMenuItem>
        <DropdownMenuItem>Rename</DropdownMenuItem>
        <DropdownMenuSeparator />
        <DropdownMenuItem>Delete</DropdownMenuItem>
      </DropdownMenuContent>
    </DropdownMenu>
  );
}

/** Dashboard, a collapsible Analytics section, Tracker, and Settings. */
function MainNav() {
  return (
    <SidebarMenu>
      <SidebarMenuItem>
        <SidebarMenuButton isActive tooltip="Dashboard" render={link}>
          <HomeIcon />
          <span>Dashboard</span>
        </SidebarMenuButton>
      </SidebarMenuItem>
      <Collapsible defaultOpen render={<SidebarMenuItem />}>
        <CollapsibleTrigger
          render={<SidebarMenuButton tooltip="Analytics" />}
          className="group/collapsible"
        >
          <BarChart3Icon />
          <span>Analytics</span>
          <ChevronRightIcon className="ml-auto size-3.5 transition-[rotate] duration-150 group-data-panel-open/collapsible:rotate-90 motion-reduce:transition-none" />
        </CollapsibleTrigger>
        <CollapsibleContent>
          <SidebarMenuSub>
            {ANALYTICS.map((title) => (
              <SidebarMenuSubItem key={title}>
                <SidebarMenuSubButton render={link}>
                  <span>{title}</span>
                </SidebarMenuSubButton>
              </SidebarMenuSubItem>
            ))}
          </SidebarMenuSub>
        </CollapsibleContent>
      </Collapsible>
      <SidebarMenuItem>
        <SidebarMenuButton tooltip="Tracker" render={link}>
          <ListChecksIcon />
          <span>Tracker</span>
        </SidebarMenuButton>
        <NewBadge />
      </SidebarMenuItem>
      <Collapsible render={<SidebarMenuItem />}>
        <CollapsibleTrigger
          render={<SidebarMenuButton tooltip="Settings" />}
          className="group/collapsible"
        >
          <SettingsIcon />
          <span>Settings</span>
          <ChevronRightIcon className="ml-auto size-3.5 transition-[rotate] duration-150 group-data-panel-open/collapsible:rotate-90 motion-reduce:transition-none" />
        </CollapsibleTrigger>
        <CollapsibleContent>
          <SidebarMenuSub>
            {["General", "Billing", "Members"].map((title) => (
              <SidebarMenuSubItem key={title}>
                <SidebarMenuSubButton render={link}>
                  <span>{title}</span>
                </SidebarMenuSubButton>
              </SidebarMenuSubItem>
            ))}
          </SidebarMenuSub>
        </CollapsibleContent>
      </Collapsible>
    </SidebarMenu>
  );
}

function FlatNav({ activeIndex = 0 }: { activeIndex?: number }) {
  return (
    <SidebarMenu>
      {NAV.map((item, index) => (
        <SidebarMenuItem key={item.title}>
          <SidebarMenuButton
            isActive={index === activeIndex}
            tooltip={item.title}
            render={link}
          >
            <item.icon />
            <span>{item.title}</span>
          </SidebarMenuButton>
          {"badge" in item ? <NewBadge /> : null}
        </SidebarMenuItem>
      ))}
    </SidebarMenu>
  );
}

function FooterNav() {
  return (
    <SidebarMenu>
      <SidebarMenuItem>
        <SidebarMenuButton tooltip="Help & Information" render={link}>
          <CircleHelpIcon />
          <span>Help &amp; Information</span>
        </SidebarMenuButton>
      </SidebarMenuItem>
      <SidebarMenuItem>
        <SidebarMenuButton tooltip="Log out" render={link}>
          <LogOutIcon />
          <span>Log out</span>
        </SidebarMenuButton>
      </SidebarMenuItem>
    </SidebarMenu>
  );
}

function UserMenu() {
  return (
    <SidebarMenu>
      <SidebarMenuItem>
        <DropdownMenu>
          <DropdownMenuTrigger
            render={<SidebarMenuButton size="lg" tooltip="Junior Garcia" />}
          >
            <Avatar size="sm">
              <AvatarFallback>JG</AvatarFallback>
            </Avatar>
            <div className="grid min-w-0 flex-1 text-left leading-tight">
              <span className="truncate font-medium">Junior Garcia</span>
              <span className="truncate text-muted-foreground text-xs">
                junior@heroui.com
              </span>
            </div>
            <ChevronsUpDownIcon className="ml-auto" />
          </DropdownMenuTrigger>
          <DropdownMenuContent side="top" align="start" className="w-56">
            <DropdownMenuItem>
              <UserIcon />
              Profile
            </DropdownMenuItem>
            <DropdownMenuItem>
              <SettingsIcon />
              Settings
            </DropdownMenuItem>
            <DropdownMenuSeparator />
            <DropdownMenuItem>
              <LogOutIcon />
              Log out
            </DropdownMenuItem>
          </DropdownMenuContent>
        </DropdownMenu>
      </SidebarMenuItem>
    </SidebarMenu>
  );
}

/** The navbar row: trigger, breadcrumb, and actions, like HeroUI's AppLayout. */
function Navbar({ title = "Dashboard" }: { title?: string }) {
  return (
    <header className="sticky top-0 z-10 flex h-16 shrink-0 items-center gap-4 bg-inherit px-6">
      <SidebarTrigger className="-ms-2" />
      <div className="flex min-w-0 items-center gap-2 font-medium text-sm">
        <HomeIcon className="size-4 shrink-0" />
        <span className="truncate">{title}</span>
      </div>
      <div className="ms-auto flex items-center gap-1">
        <Button size="icon-sm" variant="ghost" aria-label="Search">
          <SearchIcon />
        </Button>
        <Button size="icon-sm" variant="ghost" aria-label="Notifications">
          <BellIcon />
        </Button>
        <Separator orientation="vertical" className="mx-1 h-5 self-center!" />
        <Avatar size="sm" className="size-7">
          <AvatarFallback className="text-xs">JG</AvatarFallback>
        </Avatar>
      </div>
    </header>
  );
}

function PageBody({ children }: { children?: ReactNode }) {
  return (
    <div className="flex flex-col gap-6 px-6 pt-2 pb-6">
      <div className="flex flex-col gap-2">
        <h1 className="font-semibold text-xl">Dashboard</h1>
        <p className="max-w-prose text-muted-foreground text-sm">
          {children ??
            "Press ⌘B or click the rail to collapse the sidebar. Switch the viewport to Mobile to get the sheet."}
        </p>
      </div>
      <div className="grid gap-4 sm:grid-cols-3">
        {["Revenue", "Orders", "Visitors"].map((label) => (
          <div
            key={label}
            className="flex h-24 flex-col justify-between rounded-3xl bg-surface p-4 shadow-surface"
          >
            <span className="text-muted-foreground text-sm">{label}</span>
            <span className="h-4 w-20 rounded-full bg-default" />
          </div>
        ))}
      </div>
      <div className="h-80 rounded-3xl bg-surface shadow-surface" />
    </div>
  );
}

function AppShell({
  sidebar,
  children,
  side,
  defaultOpen,
}: {
  sidebar: ReactNode;
  children?: ReactNode;
  side?: SidebarProps["side"];
  defaultOpen?: boolean;
}) {
  return (
    <SidebarProvider defaultOpen={defaultOpen}>
      {side === "right" ? null : sidebar}
      <SidebarInset>
        <Navbar />
        {children ?? <PageBody />}
      </SidebarInset>
      {side === "right" ? sidebar : null}
    </SidebarProvider>
  );
}

function DefaultSidebar(props: SidebarProps) {
  return (
    <Sidebar collapsible="icon" {...props}>
      <SidebarHeader>
        <Brand />
      </SidebarHeader>
      <SidebarContent>
        <SidebarGroup>
          <MainNav />
        </SidebarGroup>
      </SidebarContent>
      <SidebarFooter>
        <FooterNav />
      </SidebarFooter>
      <SidebarRail />
    </Sidebar>
  );
}

function GroupedSidebar(props: SidebarProps) {
  return (
    <Sidebar collapsible="icon" {...props}>
      <SidebarHeader>
        <Brand />
      </SidebarHeader>
      <SidebarContent>
        <SidebarGroup>
          <SidebarGroupLabel>Platform</SidebarGroupLabel>
          <SidebarGroupContent>
            <FlatNav />
          </SidebarGroupContent>
        </SidebarGroup>
        <SidebarSeparator />
        <SidebarGroup>
          <SidebarGroupLabel>Projects</SidebarGroupLabel>
          <SidebarGroupAction aria-label="Add project">
            <PlusIcon />
          </SidebarGroupAction>
          <SidebarGroupContent>
            <SidebarMenu>
              {PROJECTS.map((project) => (
                <SidebarMenuItem key={project.title}>
                  <SidebarMenuButton tooltip={project.title} render={link}>
                    <project.icon />
                    <span>{project.title}</span>
                  </SidebarMenuButton>
                  <RowActions label={project.title} />
                </SidebarMenuItem>
              ))}
            </SidebarMenu>
          </SidebarGroupContent>
        </SidebarGroup>
      </SidebarContent>
      <SidebarFooter>
        <UserMenu />
      </SidebarFooter>
      <SidebarRail />
    </Sidebar>
  );
}

export const stories: StoryFile = {
  description:
    "A responsive app sidebar: collapses to an icon rail on desktop and becomes a sheet on mobile.",
  layout: "fullscreen",
  stories: [
    {
      name: "App layout",
      description:
        "Full-height sidebar with a navbar and content column. Collapses to icons with ⌘B, the trigger, or the rail.",
      render: () => <AppShell sidebar={<DefaultSidebar />} />,
    },
    {
      name: "With groups",
      description:
        "Labeled groups with a separator, a group action, row actions on hover, and a user menu.",
      render: () => <AppShell sidebar={<GroupedSidebar />} />,
    },
    {
      name: "Inset variant",
      description:
        "Transparent sidebar; the content sits on a surface card. Collapses off-canvas.",
      render: () => (
        <AppShell
          sidebar={<GroupedSidebar variant="inset" collapsible="offcanvas" />}
        />
      ),
    },
    {
      name: "Floating variant",
      description: "Detached from the edge with rounded corners and a shadow.",
      render: () => (
        <AppShell sidebar={<DefaultSidebar variant="floating" />} />
      ),
    },
    {
      name: "Right side",
      render: () => (
        <AppShell side="right" sidebar={<DefaultSidebar side="right" />} />
      ),
    },
    {
      name: "Icon only",
      description:
        "Starts collapsed to the 48px rail; items show tooltips on hover.",
      render: () => (
        <AppShell defaultOpen={false} sidebar={<DefaultSidebar />} />
      ),
    },
    {
      name: "Offcanvas",
      description: "Slides fully off-screen when collapsed.",
      render: () => (
        <AppShell sidebar={<DefaultSidebar collapsible="offcanvas" />} />
      ),
    },
    {
      name: "Loading",
      render: () => (
        <AppShell
          sidebar={
            <Sidebar collapsible="icon">
              <SidebarHeader>
                <Brand />
              </SidebarHeader>
              <SidebarContent>
                <SidebarGroup>
                  <SidebarMenu>
                    {["a", "b", "c", "d", "e"].map((key) => (
                      <SidebarMenuItem key={key}>
                        <SidebarMenuSkeleton showIcon />
                      </SidebarMenuItem>
                    ))}
                  </SidebarMenu>
                </SidebarGroup>
              </SidebarContent>
            </Sidebar>
          }
        />
      ),
    },
  ],
};
