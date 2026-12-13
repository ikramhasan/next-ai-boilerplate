import {
  BellIcon,
  ChevronDownIcon,
  ChevronRightIcon,
  CloudIcon,
  EllipsisIcon,
  FileIcon,
  FolderIcon,
  GlobeIcon,
  LaptopIcon,
  MonitorIcon,
  MoonIcon,
  PaletteIcon,
  ShieldIcon,
  SmartphoneIcon,
  SunIcon,
  UserIcon,
} from "lucide-react";
import type { StoryFile } from "@/components/storyboard/types";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Checkbox } from "@/components/ui/checkbox";
import {
  Item,
  ItemActions,
  ItemContent,
  ItemDescription,
  ItemGroup,
  ItemMedia,
  ItemTitle,
} from "@/components/ui/item";
import {
  NativeSelect,
  NativeSelectOption,
} from "@/components/ui/native-select";
import { Switch } from "@/components/ui/switch";

const VARIANTS = [
  ["default", "Default", "Surface background with shadow", GlobeIcon],
  ["secondary", "Secondary", "Secondary surface, no shadow", PaletteIcon],
  ["tertiary", "Tertiary", "Tertiary surface, no shadow", MoonIcon],
  ["outline", "Outline", "Transparent with border, no shadow", SunIcon],
  [
    "transparent",
    "Transparent",
    "No background, no border, no shadow",
    BellIcon,
  ],
] as const;

const FILES = [
  ["documents", "Documents", "Updated 2 days ago", FolderIcon],
  ["photos", "Photos", "Updated 1 week ago", FolderIcon],
  ["readme", "README.md", "Updated 3 hours ago", FileIcon],
  ["package", "package.json", "Updated Yesterday", FileIcon],
  ["src", "src", "Updated Just now", FolderIcon],
  ["gitignore", ".gitignore", "Updated 2 weeks ago", FileIcon],
] as const;

const SETTINGS = [
  ["Profile", "Update your personal information", UserIcon],
  ["Security", "Manage passwords and 2FA", ShieldIcon],
  ["Cloud sync", "Sync data across your devices", CloudIcon],
] as const;

const DISABLED_FILES = [
  ["Documents", FolderIcon, false],
  ["Budget.xlsx", FileIcon, false],
  ["Archived.zip", FileIcon, true],
  ["Photos", FolderIcon, false],
  ["Old backup.tar", FileIcon, true],
  ["README.md", FileIcon, false],
] as const;

function Chevron() {
  return <ChevronRightIcon aria-hidden="true" />;
}

function FileList({
  variant,
  selectable = false,
}: {
  variant: "primary" | "secondary";
  selectable?: boolean;
}) {
  return (
    <ItemGroup variant={variant} aria-label="Files" className="w-[440px]">
      {FILES.map(([id, title, description, Icon], index) => (
        <Item key={id} role="listitem">
          {selectable ? (
            <Checkbox
              aria-label={`Select ${title}`}
              defaultChecked={index === 1}
              variant={variant === "primary" ? "secondary" : "default"}
            />
          ) : null}
          <ItemMedia>
            <Icon />
          </ItemMedia>
          <ItemContent>
            <ItemTitle>{title}</ItemTitle>
            <ItemDescription>{description}</ItemDescription>
          </ItemContent>
        </Item>
      ))}
    </ItemGroup>
  );
}

export const stories: StoryFile = {
  description:
    "A row card with icon, title, description and trailing action (HeroUI Pro ItemCard), and lists of them (ListView).",
  stories: [
    {
      name: "Default",
      render: () => (
        <Item className="w-[452px]">
          <ItemMedia variant="icon">
            <GlobeIcon />
          </ItemMedia>
          <ItemContent>
            <ItemTitle>Language</ItemTitle>
            <ItemDescription>Choose your preferred language</ItemDescription>
          </ItemContent>
          <ItemActions>
            <Button size="sm" variant="outline">
              English
              <ChevronDownIcon />
            </Button>
          </ItemActions>
        </Item>
      ),
    },
    {
      name: "Wallet card",
      render: () => (
        <Item className="w-[452px]">
          <ItemMedia
            variant="icon"
            className="size-10 rounded-full bg-success text-lg"
          >
            <span aria-hidden="true">🏖️</span>
          </ItemMedia>
          <ItemContent>
            <ItemTitle>SLMobbin's</ItemTitle>
            <ItemDescription>0x9DC5...621a</ItemDescription>
          </ItemContent>
          <ItemActions>
            <div className="text-end">
              <p className="text-sm font-semibold text-foreground">$34.99</p>
              <p className="text-xs text-muted-foreground">0.021 ETH</p>
            </div>
            <Button size="icon-sm" variant="ghost" aria-label="Wallet actions">
              <EllipsisIcon />
            </Button>
          </ItemActions>
        </Item>
      ),
    },
    {
      name: "Device list",
      render: () => (
        <ItemGroup className="w-[452px]">
          <Item role="listitem">
            <ItemMedia variant="icon">
              <LaptopIcon />
            </ItemMedia>
            <ItemContent>
              <ItemTitle>MacBook Pro</ItemTitle>
              <ItemDescription>Last active: 2 minutes ago</ItemDescription>
            </ItemContent>
            <ItemActions>
              <Badge variant="soft" color="success" size="sm">
                Active
              </Badge>
            </ItemActions>
          </Item>
          <Item role="listitem">
            <ItemMedia variant="icon">
              <MonitorIcon />
            </ItemMedia>
            <ItemContent>
              <ItemTitle>iMac</ItemTitle>
              <ItemDescription>Last active: 3 days ago</ItemDescription>
            </ItemContent>
            <ItemActions>
              <Button size="sm" variant="outline">
                Revoke
              </Button>
            </ItemActions>
          </Item>
          <Item role="listitem">
            <ItemMedia variant="icon">
              <SmartphoneIcon />
            </ItemMedia>
            <ItemContent>
              <ItemTitle>iPhone 15 Pro</ItemTitle>
              <ItemDescription>Last active: 1 hour ago</ItemDescription>
            </ItemContent>
            <ItemActions>
              <Button size="sm" variant="outline">
                Revoke
              </Button>
            </ItemActions>
          </Item>
        </ItemGroup>
      ),
    },
    {
      name: "Variants",
      render: () => (
        <div className="flex w-[452px] flex-col gap-3">
          {VARIANTS.map(([variant, title, description, Icon]) => (
            <Item key={variant} variant={variant}>
              <ItemMedia variant="icon">
                <Icon />
              </ItemMedia>
              <ItemContent>
                <ItemTitle>{title}</ItemTitle>
                <ItemDescription>{description}</ItemDescription>
              </ItemContent>
              <ItemActions>
                <Chevron />
              </ItemActions>
            </Item>
          ))}
        </div>
      ),
    },
    {
      name: "Without icon",
      render: () => (
        <Item className="w-[452px]">
          <ItemContent>
            <ItemTitle>Delete account</ItemTitle>
            <ItemDescription>
              Permanently remove your account and all data
            </ItemDescription>
          </ItemContent>
          <ItemActions>
            <Button size="sm" variant="destructive-soft">
              Delete
            </Button>
          </ItemActions>
        </Item>
      ),
    },
    {
      name: "Title only",
      render: () => (
        <Item className="w-[452px]">
          <ItemMedia variant="icon">
            <PaletteIcon />
          </ItemMedia>
          <ItemContent>
            <ItemTitle>Appearance</ItemTitle>
          </ItemContent>
          <ItemActions>
            <Chevron />
          </ItemActions>
        </Item>
      ),
    },
    {
      name: "With switch",
      render: () => (
        <Item className="w-[452px]">
          <ItemMedia variant="icon">
            <MoonIcon />
          </ItemMedia>
          <ItemContent>
            <ItemTitle>Dark mode</ItemTitle>
            <ItemDescription>Use dark theme across the app</ItemDescription>
          </ItemContent>
          <ItemActions>
            <Switch aria-label="Dark mode" />
          </ItemActions>
        </Item>
      ),
    },
    {
      name: "With select",
      render: () => (
        <Item className="w-[452px]">
          <ItemMedia variant="icon">
            <GlobeIcon />
          </ItemMedia>
          <ItemContent>
            <ItemTitle>Language</ItemTitle>
            <ItemDescription>Choose your preferred language</ItemDescription>
          </ItemContent>
          <ItemActions>
            <NativeSelect size="sm" aria-label="Language" defaultValue="en">
              <NativeSelectOption value="en">English</NativeSelectOption>
              <NativeSelectOption value="es">Spanish</NativeSelectOption>
              <NativeSelectOption value="fr">French</NativeSelectOption>
              <NativeSelectOption value="ja">Japanese</NativeSelectOption>
            </NativeSelect>
          </ItemActions>
        </Item>
      ),
    },
    {
      name: "Vertical stack",
      render: () => (
        <ItemGroup className="w-[452px]">
          {SETTINGS.map(([title, description, Icon]) => (
            <Item key={title} role="listitem">
              <ItemMedia variant="icon">
                <Icon />
              </ItemMedia>
              <ItemContent>
                <ItemTitle>{title}</ItemTitle>
                <ItemDescription>{description}</ItemDescription>
              </ItemContent>
              <ItemActions>
                <Chevron />
              </ItemActions>
            </Item>
          ))}
        </ItemGroup>
      ),
    },
    {
      name: "Email setting",
      render: () => (
        <Item className="w-[552px] max-w-full">
          <ItemContent>
            <ItemTitle>
              junior@heroui.com
              <Badge size="sm" variant="soft" className="ms-2 align-middle">
                Primary
              </Badge>
            </ItemTitle>
            <ItemDescription>
              Notifications and account updates will be sent to this address.
            </ItemDescription>
          </ItemContent>
          <ItemActions>
            <Button size="icon-sm" variant="outline" aria-label="Actions">
              <EllipsisIcon />
            </Button>
          </ItemActions>
        </Item>
      ),
    },
    {
      name: "Pressable",
      description:
        "Rendered as a button or link, the item gets a hover and press wash.",
      render: () => (
        <div className="flex w-[452px] flex-col gap-4">
          <Item render={<button type="button" />}>
            <ItemMedia variant="icon">
              <UserIcon />
            </ItemMedia>
            <ItemContent>
              <ItemTitle>Account settings</ItemTitle>
              <ItemDescription>Manage your account preferences</ItemDescription>
            </ItemContent>
            <ItemActions>
              <Chevron />
            </ItemActions>
          </Item>
          <Item render={<a href="#security" />}>
            <ItemMedia variant="icon">
              <ShieldIcon />
            </ItemMedia>
            <ItemContent>
              <ItemTitle>Security</ItemTitle>
              <ItemDescription>
                Passwords and two-factor authentication
              </ItemDescription>
            </ItemContent>
            <ItemActions>
              <Chevron />
            </ItemActions>
          </Item>
        </div>
      ),
    },
    {
      name: "List view",
      description:
        '`ItemGroup variant="primary"`: a surface-secondary shell with the items joined into one card.',
      render: () => <FileList variant="primary" />,
    },
    {
      name: "List view secondary",
      description:
        '`ItemGroup variant="secondary"`: no shell, transparent rows with dividers.',
      render: () => <FileList variant="secondary" />,
    },
    {
      name: "List view selection",
      description:
        "Rows holding a checked checkbox get the selected tint (surface/10 on primary, accent soft on secondary).",
      render: () => (
        <div className="flex flex-col gap-6">
          <FileList variant="primary" selectable />
          <FileList variant="secondary" selectable />
        </div>
      ),
    },
    {
      name: "List view disabled",
      render: () => (
        <ItemGroup variant="primary" aria-label="Files" className="w-[440px]">
          {DISABLED_FILES.map(([title, Icon, disabled]) => (
            <Item
              key={title}
              role="listitem"
              aria-disabled={disabled ? true : undefined}
            >
              <ItemMedia>
                <Icon />
              </ItemMedia>
              <ItemContent>
                <ItemTitle>{title}</ItemTitle>
              </ItemContent>
            </Item>
          ))}
        </ItemGroup>
      ),
    },
  ],
};
