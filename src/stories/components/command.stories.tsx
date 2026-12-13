import { Dialog as DialogPrimitive } from "@base-ui/react/dialog";
import {
  CalculatorIcon,
  CalendarIcon,
  CreditCardIcon,
  FilePlusIcon,
  FolderPlusIcon,
  PaletteIcon,
  SettingsIcon,
  SmileIcon,
  UserIcon,
  UserPenIcon,
} from "lucide-react";
import type { StoryFile } from "@/components/storyboard/types";
import { Button } from "@/components/ui/button";
import {
  Command,
  CommandDialog,
  CommandEmpty,
  CommandGroup,
  CommandInput,
  CommandItem,
  CommandList,
  CommandSeparator,
  CommandShortcut,
} from "@/components/ui/command";
import { DialogTrigger } from "@/components/ui/dialog";

// A detached trigger, so the story needs no open state. Created on first
// render: story modules are also loaded on the server, where Base UI's
// `createHandle` is a client reference.
let paletteHandle: DialogPrimitive.Handle<unknown> | undefined;

function getPaletteHandle() {
  paletteHandle ??= DialogPrimitive.createHandle();
  return paletteHandle;
}

function PaletteItems() {
  return (
    <>
      <CommandEmpty>No results found.</CommandEmpty>
      <CommandGroup heading="Actions">
        <CommandItem>
          <FilePlusIcon />
          <span>Create new file…</span>
        </CommandItem>
        <CommandItem>
          <FolderPlusIcon />
          <span>Create new folder…</span>
        </CommandItem>
        <CommandItem>
          <UserPenIcon />
          <span>Assign to me</span>
        </CommandItem>
      </CommandGroup>
      <CommandGroup heading="Settings">
        <CommandItem>
          <SettingsIcon />
          <span>Preferences</span>
        </CommandItem>
        <CommandItem>
          <PaletteIcon />
          <span>Change theme</span>
        </CommandItem>
      </CommandGroup>
    </>
  );
}

function PaletteDialog() {
  const handle = getPaletteHandle();

  return (
    <>
      <DialogTrigger handle={handle} render={<Button variant="secondary" />}>
        Open command palette
        <kbd className="font-sans text-xs text-muted-foreground">⌘K</kbd>
      </DialogTrigger>
      <CommandDialog handle={handle}>
        <Command>
          <CommandInput placeholder="Type a command or search..." />
          <CommandList>
            <PaletteItems />
          </CommandList>
        </Command>
      </CommandDialog>
    </>
  );
}

function Inline() {
  return (
    <Command className="h-auto max-w-lg shadow-overlay">
      <CommandInput placeholder="Type a command or search..." />
      <CommandList>
        <CommandEmpty>No results found.</CommandEmpty>
        <CommandGroup heading="Suggestions">
          <CommandItem>
            <CalendarIcon />
            <span>Calendar</span>
          </CommandItem>
          <CommandItem>
            <SmileIcon />
            <span>Search emoji</span>
          </CommandItem>
          <CommandItem disabled>
            <CalculatorIcon />
            <span>Calculator</span>
          </CommandItem>
        </CommandGroup>
        <CommandSeparator />
        <CommandGroup heading="Settings">
          <CommandItem>
            <UserIcon />
            <span>Profile</span>
            <CommandShortcut>⌘P</CommandShortcut>
          </CommandItem>
          <CommandItem>
            <CreditCardIcon />
            <span>Billing</span>
            <CommandShortcut>⌘B</CommandShortcut>
          </CommandItem>
          <CommandItem>
            <SettingsIcon />
            <span>Settings</span>
            <CommandShortcut>⌘S</CommandShortcut>
          </CommandItem>
        </CommandGroup>
      </CommandList>
    </Command>
  );
}

function Empty() {
  return (
    <Command className="h-auto max-w-lg shadow-overlay">
      <CommandInput placeholder="Search..." value="zzz" />
      <CommandList>
        <PaletteItems />
      </CommandList>
    </Command>
  );
}

export const stories: StoryFile = {
  description:
    "A searchable command palette with groups and keyboard navigation. HeroUI Pro Command.",
  layout: "padded",
  stories: [
    { name: "Dialog", layout: "centered", render: PaletteDialog },
    { name: "Inline", render: Inline },
    { name: "Empty", render: Empty },
  ],
};
