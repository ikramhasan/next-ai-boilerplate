import {
  ClipboardIcon,
  CopyIcon,
  PencilIcon,
  ScissorsIcon,
  TrashIcon,
} from "lucide-react";
import type { ReactNode } from "react";
import type { StoryFile } from "@/components/storyboard/types";
import {
  ContextMenu,
  ContextMenuCheckboxItem,
  ContextMenuContent,
  ContextMenuGroup,
  ContextMenuItem,
  ContextMenuLabel,
  ContextMenuRadioGroup,
  ContextMenuRadioItem,
  ContextMenuSeparator,
  ContextMenuShortcut,
  ContextMenuSub,
  ContextMenuSubContent,
  ContextMenuSubTrigger,
  ContextMenuTrigger,
} from "@/components/ui/context-menu";

function Area({
  children,
  label = "Right-click here",
  disabled,
}: {
  children: ReactNode;
  label?: string;
  disabled?: boolean;
}) {
  return (
    <ContextMenu disabled={disabled}>
      <ContextMenuTrigger className="flex h-48 w-80 items-center justify-center rounded-2xl border border-dashed border-border-secondary text-sm text-muted-foreground">
        {label}
      </ContextMenuTrigger>
      <ContextMenuContent>{children}</ContextMenuContent>
    </ContextMenu>
  );
}

function Basic() {
  return (
    <Area>
      <ContextMenuItem>
        Back
        <ContextMenuShortcut>⌘[</ContextMenuShortcut>
      </ContextMenuItem>
      <ContextMenuItem disabled>
        Forward
        <ContextMenuShortcut>⌘]</ContextMenuShortcut>
      </ContextMenuItem>
      <ContextMenuItem>
        Reload
        <ContextMenuShortcut>⌘R</ContextMenuShortcut>
      </ContextMenuItem>
      <ContextMenuSeparator />
      <ContextMenuItem>View Page Source</ContextMenuItem>
      <ContextMenuItem>Inspect</ContextMenuItem>
    </Area>
  );
}

function WithSections() {
  return (
    <Area>
      <ContextMenuGroup>
        <ContextMenuLabel>Edit</ContextMenuLabel>
        <ContextMenuItem>
          <ScissorsIcon />
          Cut
          <ContextMenuShortcut>⌘X</ContextMenuShortcut>
        </ContextMenuItem>
        <ContextMenuItem>
          <CopyIcon />
          Copy
          <ContextMenuShortcut>⌘C</ContextMenuShortcut>
        </ContextMenuItem>
        <ContextMenuItem>
          <ClipboardIcon />
          Paste
          <ContextMenuShortcut>⌘V</ContextMenuShortcut>
        </ContextMenuItem>
      </ContextMenuGroup>
      <ContextMenuSeparator />
      <ContextMenuGroup>
        <ContextMenuLabel>File</ContextMenuLabel>
        <ContextMenuItem>
          <PencilIcon />
          Rename
        </ContextMenuItem>
        <ContextMenuItem variant="destructive">
          <TrashIcon />
          Delete
          <ContextMenuShortcut>⌘⌫</ContextMenuShortcut>
        </ContextMenuItem>
      </ContextMenuGroup>
    </Area>
  );
}

function WithSelection() {
  return (
    <Area>
      <ContextMenuGroup>
        <ContextMenuLabel>View</ContextMenuLabel>
        <ContextMenuCheckboxItem defaultChecked closeOnClick={false}>
          Show bookmarks bar
        </ContextMenuCheckboxItem>
        <ContextMenuCheckboxItem closeOnClick={false}>
          Show full URLs
        </ContextMenuCheckboxItem>
      </ContextMenuGroup>
      <ContextMenuSeparator />
      <ContextMenuGroup>
        <ContextMenuLabel>Sort by</ContextMenuLabel>
        <ContextMenuRadioGroup defaultValue="name">
          <ContextMenuRadioItem value="name">Name</ContextMenuRadioItem>
          <ContextMenuRadioItem value="date">
            Date modified
          </ContextMenuRadioItem>
          <ContextMenuRadioItem value="size">Size</ContextMenuRadioItem>
        </ContextMenuRadioGroup>
      </ContextMenuGroup>
    </Area>
  );
}

function WithSubmenus() {
  return (
    <Area>
      <ContextMenuItem>Open</ContextMenuItem>
      <ContextMenuItem>Open in new tab</ContextMenuItem>
      <ContextMenuSub>
        <ContextMenuSubTrigger>Share</ContextMenuSubTrigger>
        <ContextMenuSubContent>
          <ContextMenuItem>Copy link</ContextMenuItem>
          <ContextMenuItem>Email</ContextMenuItem>
          <ContextMenuSub>
            <ContextMenuSubTrigger>Social</ContextMenuSubTrigger>
            <ContextMenuSubContent>
              <ContextMenuItem>X / Twitter</ContextMenuItem>
              <ContextMenuItem>Facebook</ContextMenuItem>
            </ContextMenuSubContent>
          </ContextMenuSub>
        </ContextMenuSubContent>
      </ContextMenuSub>
      <ContextMenuSeparator />
      <ContextMenuItem variant="destructive">Delete</ContextMenuItem>
    </Area>
  );
}

function Disabled() {
  return (
    <Area disabled label="Context menu disabled">
      <ContextMenuItem>Unreachable</ContextMenuItem>
    </Area>
  );
}

export const stories: StoryFile = {
  description:
    "A menu that opens at the pointer on right-click (long press on touch). HeroUI Pro ContextMenu.",
  stories: [
    { name: "Default", render: Basic },
    { name: "With sections", render: WithSections },
    { name: "With selection", render: WithSelection },
    { name: "With submenus", render: WithSubmenus },
    { name: "Disabled", render: Disabled },
  ],
};
