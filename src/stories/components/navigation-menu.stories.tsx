import {
  BellIcon,
  BookOpenIcon,
  BoxIcon,
  ChartLineIcon,
  CodeIcon,
  LayersIcon,
  type LucideIcon,
  PaletteIcon,
  SearchIcon,
  ShieldCheckIcon,
  ZapIcon,
} from "lucide-react";
import type { StoryFile } from "@/components/storyboard/types";
import { Button } from "@/components/ui/button";
import {
  NavigationMenu,
  NavigationMenuContent,
  NavigationMenuItem,
  NavigationMenuLink,
  NavigationMenuList,
  NavigationMenuTrigger,
} from "@/components/ui/navigation-menu";

const PRODUCTS: { title: string; description: string; icon: LucideIcon }[] = [
  {
    title: "Analytics",
    description: "Track metrics across every project.",
    icon: ChartLineIcon,
  },
  {
    title: "Automations",
    description: "Run workflows when events happen.",
    icon: ZapIcon,
  },
  {
    title: "Security",
    description: "SSO, audit logs, and access controls.",
    icon: ShieldCheckIcon,
  },
  {
    title: "Integrations",
    description: "Connect the tools your team uses.",
    icon: LayersIcon,
  },
];

const RESOURCES: { title: string; icon: LucideIcon }[] = [
  { title: "Documentation", icon: BookOpenIcon },
  { title: "Components", icon: BoxIcon },
  { title: "Theming", icon: PaletteIcon },
  { title: "API reference", icon: CodeIcon },
];

function Logo() {
  return (
    <span className="flex shrink-0 items-center gap-2 text-base font-semibold">
      <span className="flex size-6 items-center justify-center rounded-md bg-foreground text-background">
        <BoxIcon className="size-4" />
      </span>
      Acme
    </span>
  );
}

function ProductMenu() {
  return (
    <ul className="grid w-[30rem] grid-cols-2 gap-0.5">
      {PRODUCTS.map(({ title, description, icon: Icon }) => (
        <li key={title}>
          <NavigationMenuLink href="#" className="items-start">
            <Icon className="mt-0.5 text-muted-foreground" />
            <span className="flex flex-col gap-0.5">
              <span className="font-medium">{title}</span>
              <span className="text-xs text-muted-foreground">
                {description}
              </span>
            </span>
          </NavigationMenuLink>
        </li>
      ))}
    </ul>
  );
}

function ResourceMenu() {
  return (
    <ul className="flex w-56 flex-col gap-0.5">
      {RESOURCES.map(({ title, icon: Icon }) => (
        <li key={title}>
          <NavigationMenuLink href="#">
            <Icon className="text-muted-foreground" />
            {title}
          </NavigationMenuLink>
        </li>
      ))}
    </ul>
  );
}

function Menu() {
  return (
    <NavigationMenu>
      <NavigationMenuList>
        <NavigationMenuItem>
          <NavigationMenuTrigger>Products</NavigationMenuTrigger>
          <NavigationMenuContent>
            <ProductMenu />
          </NavigationMenuContent>
        </NavigationMenuItem>
        <NavigationMenuItem>
          <NavigationMenuTrigger>Resources</NavigationMenuTrigger>
          <NavigationMenuContent>
            <ResourceMenu />
          </NavigationMenuContent>
        </NavigationMenuItem>
        <NavigationMenuItem>
          <NavigationMenuLink href="#" active>
            Customers
          </NavigationMenuLink>
        </NavigationMenuItem>
        <NavigationMenuItem>
          <NavigationMenuLink href="#">Pricing</NavigationMenuLink>
        </NavigationMenuItem>
      </NavigationMenuList>
    </NavigationMenu>
  );
}

export const stories: StoryFile = {
  description:
    "No direct HeroUI equivalent: navbar items from HeroUI Pro Navbar, panels styled like the HeroUI Dropdown popover.",
  layout: "padded",
  stories: [
    {
      name: "Basic",
      render: () => (
        <div className="flex min-h-80 justify-center">
          <Menu />
        </div>
      ),
    },
    {
      name: "In a navbar",
      description:
        "Composed like HeroUI Pro's floating navbar: brand, items, actions.",
      render: () => (
        <div className="min-h-96">
          <nav className="flex h-16 items-center gap-4 rounded-2xl border bg-background px-6 shadow-surface">
            <Logo />
            <div className="flex flex-1 justify-center">
              <Menu />
            </div>
            <div className="flex items-center gap-1">
              <Button variant="ghost" size="icon-sm" aria-label="Search">
                <SearchIcon />
              </Button>
              <Button variant="ghost" size="icon-sm" aria-label="Notifications">
                <BellIcon />
              </Button>
            </div>
          </nav>
        </div>
      ),
    },
    {
      name: "Links only",
      render: () => (
        <NavigationMenu>
          <NavigationMenuList>
            {["Features", "Customers", "Integrations", "Pricing"].map(
              (label) => (
                <NavigationMenuItem key={label}>
                  <NavigationMenuLink
                    href="#"
                    active={label === "Customers"}
                    aria-current={label === "Customers" ? "page" : undefined}
                  >
                    {label}
                  </NavigationMenuLink>
                </NavigationMenuItem>
              ),
            )}
          </NavigationMenuList>
        </NavigationMenu>
      ),
    },
  ],
};
