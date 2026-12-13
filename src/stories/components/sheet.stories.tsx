import { HomeIcon, InboxIcon, SettingsIcon, UsersIcon } from "lucide-react";
import type { StoryFile } from "@/components/storyboard/types";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import {
  Sheet,
  SheetBody,
  SheetClose,
  SheetContent,
  SheetDescription,
  SheetFooter,
  SheetHeader,
  SheetTitle,
  SheetTrigger,
} from "@/components/ui/sheet";

const NUMBERS = Array.from({ length: 30 }, (_, i) => i + 1);

const SIDES = ["bottom", "top", "left", "right"] as const;
const BACKDROPS = ["opaque", "blur", "transparent"] as const;

const capitalize = (value: string) =>
  value.charAt(0).toUpperCase() + value.slice(1);

function Basic() {
  return (
    <Sheet>
      <SheetTrigger render={<Button variant="secondary" />}>
        Open Drawer
      </SheetTrigger>
      <SheetContent>
        <SheetHeader>
          <SheetTitle>Drawer Title</SheetTitle>
        </SheetHeader>
        <SheetBody>
          <p>
            This drawer slides in from the right edge of the screen. Close it
            with the button, the Escape key, or by clicking outside.
          </p>
        </SheetBody>
        <SheetFooter>
          <SheetClose render={<Button variant="secondary" />}>
            Cancel
          </SheetClose>
          <SheetClose render={<Button />}>Confirm</SheetClose>
        </SheetFooter>
      </SheetContent>
    </Sheet>
  );
}

function Sides() {
  return SIDES.map((side) => (
    <Sheet key={side}>
      <SheetTrigger render={<Button variant="secondary" />}>
        {capitalize(side)}
      </SheetTrigger>
      <SheetContent side={side}>
        <SheetHeader>
          <SheetTitle>{capitalize(side)} Drawer</SheetTitle>
        </SheetHeader>
        <SheetBody>
          <p>
            This drawer slides in from the <strong>{side}</strong> edge of the
            screen.
          </p>
        </SheetBody>
        <SheetFooter>
          <SheetClose render={<Button variant="secondary" />}>
            Cancel
          </SheetClose>
          <SheetClose render={<Button />}>Confirm</SheetClose>
        </SheetFooter>
      </SheetContent>
    </Sheet>
  ));
}

function Scrollable() {
  return (
    <Sheet>
      <SheetTrigger render={<Button variant="secondary" />}>
        Scrollable content
      </SheetTrigger>
      <SheetContent side="bottom">
        <SheetHeader>
          <SheetTitle>Terms of Service</SheetTitle>
        </SheetHeader>
        <SheetBody>
          {NUMBERS.slice(0, 20).map((n) => (
            <p key={n} className="mb-3">
              Section {n}: Lorem ipsum dolor sit amet, consectetur adipiscing
              elit. Nullam pulvinar risus non risus hendrerit venenatis.
              Pellentesque sit amet hendrerit risus, sed porttitor quam.
            </p>
          ))}
        </SheetBody>
        <SheetFooter>
          <SheetClose render={<Button variant="secondary" />}>
            Decline
          </SheetClose>
          <SheetClose render={<Button />}>Accept</SheetClose>
        </SheetFooter>
      </SheetContent>
    </Sheet>
  );
}

function WithForm() {
  return (
    <Sheet>
      <SheetTrigger render={<Button />}>Edit profile</SheetTrigger>
      <SheetContent>
        <SheetHeader>
          <SheetTitle>Edit profile</SheetTitle>
          <SheetDescription>
            Make changes to your profile. Click save when you're done.
          </SheetDescription>
        </SheetHeader>
        <SheetBody className="flex flex-col gap-4">
          <div className="flex flex-col gap-1.5">
            <Label htmlFor="sheet-name">Name</Label>
            <Input id="sheet-name" defaultValue="Jane Doe" />
          </div>
          <div className="flex flex-col gap-1.5">
            <Label htmlFor="sheet-username">Username</Label>
            <Input id="sheet-username" defaultValue="@janedoe" />
          </div>
        </SheetBody>
        <SheetFooter>
          <SheetClose render={<Button variant="secondary" />}>
            Cancel
          </SheetClose>
          <SheetClose render={<Button />}>Save changes</SheetClose>
        </SheetFooter>
      </SheetContent>
    </Sheet>
  );
}

function Navigation() {
  const items = [
    { icon: HomeIcon, label: "Home" },
    { icon: InboxIcon, label: "Inbox" },
    { icon: UsersIcon, label: "Team" },
    { icon: SettingsIcon, label: "Settings" },
  ];

  return (
    <Sheet>
      <SheetTrigger render={<Button variant="secondary" />}>
        Open navigation
      </SheetTrigger>
      <SheetContent side="left">
        <SheetHeader>
          <SheetTitle>Navigation</SheetTitle>
        </SheetHeader>
        <SheetBody>
          <nav className="flex flex-col gap-1">
            {items.map(({ icon: Icon, label }) => (
              <SheetClose
                key={label}
                render={
                  <Button variant="ghost" className="w-full justify-start" />
                }
              >
                <Icon />
                {label}
              </SheetClose>
            ))}
          </nav>
        </SheetBody>
      </SheetContent>
    </Sheet>
  );
}

function Backdrops() {
  return BACKDROPS.map((backdrop) => (
    <Sheet key={backdrop}>
      <SheetTrigger render={<Button variant="secondary" />}>
        {capitalize(backdrop)}
      </SheetTrigger>
      <SheetContent side="bottom" backdrop={backdrop}>
        <SheetHeader>
          <SheetTitle>Backdrop: {capitalize(backdrop)}</SheetTitle>
        </SheetHeader>
        <SheetBody>
          <p>
            The <code>{backdrop}</code> backdrop sets how much of the page shows
            behind the drawer.
          </p>
        </SheetBody>
      </SheetContent>
    </Sheet>
  ));
}

export const stories: StoryFile = {
  description:
    "A panel that slides in from an edge of the screen (HeroUI Drawer).",
  stories: [
    { name: "Default", render: Basic },
    { name: "Placement", render: Sides },
    { name: "Scrollable content", render: Scrollable },
    { name: "With form", render: WithForm },
    { name: "Navigation", render: Navigation },
    { name: "Backdrop variants", render: Backdrops },
  ],
};
