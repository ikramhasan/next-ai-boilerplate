import {
  EllipsisVerticalIcon,
  FilePlusIcon,
  FolderOpenIcon,
  LinkIcon,
  MenuIcon,
  PencilIcon,
  SaveIcon,
  Share2Icon,
  TrashIcon,
} from "lucide-react";
import type { ReactNode } from "react";
import type { StoryFile } from "@/components/storyboard/types";
import { Button } from "@/components/ui/button";
import {
  DropdownMenu,
  DropdownMenuCheckboxItem,
  DropdownMenuContent,
  DropdownMenuGroup,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuRadioGroup,
  DropdownMenuRadioItem,
  DropdownMenuSeparator,
  DropdownMenuShortcut,
  DropdownMenuSub,
  DropdownMenuSubContent,
  DropdownMenuSubTrigger,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";

const FRUITS = ["Apple", "Banana", "Cherry", "Orange", "Pear"] as const;

function ActionsTrigger({ label = "Actions" }: { label?: string }) {
  return (
    <DropdownMenuTrigger render={<Button variant="secondary" />}>
      {label}
    </DropdownMenuTrigger>
  );
}

function Basic() {
  return (
    <DropdownMenu>
      <ActionsTrigger />
      <DropdownMenuContent>
        <DropdownMenuItem>New file</DropdownMenuItem>
        <DropdownMenuItem>Copy link</DropdownMenuItem>
        <DropdownMenuItem>Edit file</DropdownMenuItem>
        <DropdownMenuItem variant="destructive">Delete file</DropdownMenuItem>
      </DropdownMenuContent>
    </DropdownMenu>
  );
}

function WithIcons() {
  return (
    <DropdownMenu>
      <ActionsTrigger />
      <DropdownMenuContent>
        <DropdownMenuItem>
          <FilePlusIcon />
          New file
          <DropdownMenuShortcut>⌘N</DropdownMenuShortcut>
        </DropdownMenuItem>
        <DropdownMenuItem>
          <FolderOpenIcon />
          Open file
          <DropdownMenuShortcut>⌘O</DropdownMenuShortcut>
        </DropdownMenuItem>
        <DropdownMenuItem>
          <SaveIcon />
          Save file
          <DropdownMenuShortcut>⌘S</DropdownMenuShortcut>
        </DropdownMenuItem>
        <DropdownMenuItem variant="destructive">
          <TrashIcon />
          Delete file
          <DropdownMenuShortcut>⌘⇧D</DropdownMenuShortcut>
        </DropdownMenuItem>
      </DropdownMenuContent>
    </DropdownMenu>
  );
}

function DescribedItem({
  icon,
  label,
  description,
  shortcut,
  variant,
}: {
  icon: ReactNode;
  label: string;
  description: string;
  shortcut: string;
  variant?: "destructive";
}) {
  return (
    <DropdownMenuItem variant={variant} className="items-start">
      <span className="flex h-8 items-start pt-px">{icon}</span>
      <span className="flex flex-col">
        {label}
        <span className="text-xs font-normal text-muted-foreground">
          {description}
        </span>
      </span>
      <DropdownMenuShortcut>{shortcut}</DropdownMenuShortcut>
    </DropdownMenuItem>
  );
}

function WithDescriptions() {
  return (
    <DropdownMenu>
      <ActionsTrigger />
      <DropdownMenuContent>
        <DescribedItem
          icon={<FilePlusIcon />}
          label="New file"
          description="Create a new file"
          shortcut="⌘N"
        />
        <DescribedItem
          icon={<FolderOpenIcon />}
          label="Open file"
          description="Open an existing file"
          shortcut="⌘O"
        />
        <DescribedItem
          icon={<SaveIcon />}
          label="Save file"
          description="Save the current file"
          shortcut="⌘S"
        />
        <DescribedItem
          icon={<TrashIcon />}
          label="Delete file"
          description="Move to trash"
          shortcut="⌘⇧D"
          variant="destructive"
        />
      </DropdownMenuContent>
    </DropdownMenu>
  );
}

function WithDisabledItems() {
  return (
    <DropdownMenu>
      <DropdownMenuTrigger
        render={<Button variant="secondary" size="icon" aria-label="Menu" />}
      >
        <MenuIcon />
      </DropdownMenuTrigger>
      <DropdownMenuContent>
        <DropdownMenuItem>
          <FilePlusIcon />
          New file
        </DropdownMenuItem>
        <DropdownMenuItem disabled>
          <LinkIcon />
          Copy link
        </DropdownMenuItem>
        <DropdownMenuItem>
          <PencilIcon />
          Edit file
        </DropdownMenuItem>
        <DropdownMenuItem variant="destructive" disabled>
          <TrashIcon />
          Delete file
        </DropdownMenuItem>
      </DropdownMenuContent>
    </DropdownMenu>
  );
}

function WithSections() {
  return (
    <DropdownMenu>
      <DropdownMenuTrigger
        render={
          <Button variant="secondary" size="icon" aria-label="More actions" />
        }
      >
        <EllipsisVerticalIcon />
      </DropdownMenuTrigger>
      <DropdownMenuContent>
        <DropdownMenuGroup>
          <DropdownMenuLabel>Actions</DropdownMenuLabel>
          <DropdownMenuItem>
            <FilePlusIcon />
            New file
            <DropdownMenuShortcut>⌘N</DropdownMenuShortcut>
          </DropdownMenuItem>
          <DropdownMenuItem>
            <PencilIcon />
            Edit file
            <DropdownMenuShortcut>⌘E</DropdownMenuShortcut>
          </DropdownMenuItem>
        </DropdownMenuGroup>
        <DropdownMenuSeparator />
        <DropdownMenuGroup>
          <DropdownMenuLabel>Danger zone</DropdownMenuLabel>
          <DropdownMenuItem variant="destructive">
            <TrashIcon />
            Delete file
            <DropdownMenuShortcut>⌘⇧D</DropdownMenuShortcut>
          </DropdownMenuItem>
        </DropdownMenuGroup>
      </DropdownMenuContent>
    </DropdownMenu>
  );
}

function MultipleSelection() {
  return (
    <DropdownMenu>
      <ActionsTrigger label="Preferred fruits" />
      <DropdownMenuContent className="min-w-64">
        <DropdownMenuGroup>
          <DropdownMenuLabel>Select a fruit</DropdownMenuLabel>
          {FRUITS.map((fruit) => (
            <DropdownMenuCheckboxItem
              key={fruit}
              defaultChecked={fruit === "Apple"}
              closeOnClick={false}
            >
              {fruit}
            </DropdownMenuCheckboxItem>
          ))}
        </DropdownMenuGroup>
      </DropdownMenuContent>
    </DropdownMenu>
  );
}

function SingleSelection() {
  return (
    <DropdownMenu>
      <ActionsTrigger label="Fruit" />
      <DropdownMenuContent className="min-w-64">
        <DropdownMenuGroup>
          <DropdownMenuLabel>Select a fruit</DropdownMenuLabel>
          <DropdownMenuRadioGroup defaultValue="Apple">
            {FRUITS.map((item) => (
              <DropdownMenuRadioItem key={item} value={item}>
                {item}
              </DropdownMenuRadioItem>
            ))}
          </DropdownMenuRadioGroup>
        </DropdownMenuGroup>
      </DropdownMenuContent>
    </DropdownMenu>
  );
}

function WithKeyboardShortcuts() {
  return (
    <DropdownMenu>
      <ActionsTrigger />
      <DropdownMenuContent>
        <DropdownMenuItem>
          New file
          <DropdownMenuShortcut>⌘N</DropdownMenuShortcut>
        </DropdownMenuItem>
        <DropdownMenuItem>
          Open file
          <DropdownMenuShortcut>⌘O</DropdownMenuShortcut>
        </DropdownMenuItem>
        <DropdownMenuItem>
          Save file
          <DropdownMenuShortcut>⌘S</DropdownMenuShortcut>
        </DropdownMenuItem>
        <DropdownMenuItem variant="destructive">
          Delete file
          <DropdownMenuShortcut>⌘⇧D</DropdownMenuShortcut>
        </DropdownMenuItem>
      </DropdownMenuContent>
    </DropdownMenu>
  );
}

function WithSubmenus() {
  return (
    <DropdownMenu>
      <DropdownMenuTrigger render={<Button variant="secondary" />}>
        <Share2Icon />
        Share
      </DropdownMenuTrigger>
      <DropdownMenuContent>
        <DropdownMenuItem>Copy link</DropdownMenuItem>
        <DropdownMenuItem>Facebook</DropdownMenuItem>
        <DropdownMenuItem>X / Twitter</DropdownMenuItem>
        <DropdownMenuSub>
          <DropdownMenuSubTrigger>Other</DropdownMenuSubTrigger>
          <DropdownMenuSubContent>
            <DropdownMenuItem>WhatsApp</DropdownMenuItem>
            <DropdownMenuItem>Telegram</DropdownMenuItem>
            <DropdownMenuItem>Discord</DropdownMenuItem>
            <DropdownMenuSub>
              <DropdownMenuSubTrigger>Email</DropdownMenuSubTrigger>
              <DropdownMenuSubContent>
                <DropdownMenuItem>Work</DropdownMenuItem>
                <DropdownMenuItem>Personal</DropdownMenuItem>
              </DropdownMenuSubContent>
            </DropdownMenuSub>
          </DropdownMenuSubContent>
        </DropdownMenuSub>
      </DropdownMenuContent>
    </DropdownMenu>
  );
}

export const stories: StoryFile = {
  description:
    "A menu of actions or options that opens from a trigger. HeroUI Dropdown.",
  stories: [
    { name: "Default", render: Basic },
    { name: "With icons", render: WithIcons },
    { name: "With descriptions", render: WithDescriptions },
    { name: "With disabled items", render: WithDisabledItems },
    { name: "With sections", render: WithSections },
    { name: "Multiple selection", render: MultipleSelection },
    { name: "Single selection", render: SingleSelection },
    { name: "With keyboard shortcuts", render: WithKeyboardShortcuts },
    { name: "With submenus", render: WithSubmenus },
  ],
};
