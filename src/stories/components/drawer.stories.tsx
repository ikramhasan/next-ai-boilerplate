import type { StoryFile } from "@/components/storyboard/types";
import { Button } from "@/components/ui/button";
import {
  Drawer,
  DrawerBody,
  DrawerClose,
  DrawerContent,
  DrawerDescription,
  DrawerFooter,
  DrawerHeader,
  DrawerTitle,
  DrawerTrigger,
} from "@/components/ui/drawer";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";

const NUMBERS = Array.from({ length: 30 }, (_, i) => i + 1);

const DIRECTIONS = [
  ["down", "Bottom"],
  ["up", "Top"],
  ["left", "Left"],
  ["right", "Right"],
] as const;
const BACKDROPS = ["opaque", "blur", "transparent"] as const;

const capitalize = (value: string) =>
  value.charAt(0).toUpperCase() + value.slice(1);

function SheetActions({ confirm = "Confirm" }: { confirm?: string }) {
  return (
    <DrawerFooter>
      <DrawerClose render={<Button variant="secondary" />}>Cancel</DrawerClose>
      <DrawerClose render={<Button variant="secondary" />}>
        {confirm}
      </DrawerClose>
    </DrawerFooter>
  );
}

function Basic() {
  return (
    <Drawer showSwipeHandle>
      <DrawerTrigger render={<Button variant="secondary" />}>
        Open Sheet
      </DrawerTrigger>
      <DrawerContent showCloseButton className="mx-auto max-w-[420px]">
        <DrawerHeader>
          <DrawerTitle>Sheet Title</DrawerTitle>
        </DrawerHeader>
        <DrawerBody>
          <p className="text-muted-foreground">
            This is a bottom sheet with drag-to-dismiss. Drag the handle down to
            close it, or use the close button.
          </p>
        </DrawerBody>
        <SheetActions />
      </DrawerContent>
    </Drawer>
  );
}

function Placements() {
  return DIRECTIONS.map(([direction, label]) => (
    <Drawer
      key={direction}
      swipeDirection={direction}
      showSwipeHandle={direction === "down"}
    >
      <DrawerTrigger render={<Button variant="secondary" />}>
        {label}
      </DrawerTrigger>
      <DrawerContent showCloseButton>
        <DrawerHeader>
          <DrawerTitle>{label} Sheet</DrawerTitle>
        </DrawerHeader>
        <DrawerBody>
          <p className="text-muted-foreground">
            This sheet slides in from the <strong>{label.toLowerCase()}</strong>{" "}
            edge of the screen. Swipe it back toward that edge to dismiss it.
          </p>
        </DrawerBody>
        <SheetActions />
      </DrawerContent>
    </Drawer>
  ));
}

function SnapPoints() {
  return (
    <Drawer showSwipeHandle snapPoints={["160px", 0.6, 1]}>
      <DrawerTrigger render={<Button variant="secondary" />}>
        Snap points
      </DrawerTrigger>
      <DrawerContent showCloseButton>
        <DrawerHeader>
          <DrawerTitle>Snap points</DrawerTitle>
          <DrawerDescription>
            Drag the handle to rest at 160px, 60%, or full height.
          </DrawerDescription>
        </DrawerHeader>
        <DrawerBody>
          {NUMBERS.slice(0, 16).map((n) => (
            <p key={n} className="mb-3 text-muted-foreground">
              Item {n}: Lorem ipsum dolor sit amet, consectetur adipiscing elit.
              Nullam pulvinar risus non risus hendrerit venenatis.
            </p>
          ))}
        </DrawerBody>
      </DrawerContent>
    </Drawer>
  );
}

function Backdrops() {
  return BACKDROPS.map((backdrop) => (
    <Drawer key={backdrop} showSwipeHandle>
      <DrawerTrigger render={<Button variant="secondary" />}>
        {capitalize(backdrop)}
      </DrawerTrigger>
      <DrawerContent backdrop={backdrop} showCloseButton>
        <DrawerHeader>
          <DrawerTitle>Backdrop: {capitalize(backdrop)}</DrawerTitle>
        </DrawerHeader>
        <DrawerBody>
          <p className="text-muted-foreground">
            The <code>{backdrop}</code> backdrop sets how much of the page shows
            behind the sheet.
          </p>
        </DrawerBody>
        <SheetActions />
      </DrawerContent>
    </Drawer>
  ));
}

function Detached() {
  return (
    <Drawer showSwipeHandle>
      <DrawerTrigger render={<Button variant="secondary" />}>
        Detached
      </DrawerTrigger>
      <DrawerContent detached showCloseButton>
        <DrawerHeader>
          <DrawerTitle>Detached sheet</DrawerTitle>
        </DrawerHeader>
        <DrawerBody>
          <p className="text-muted-foreground">
            A detached sheet is inset from the screen edges and rounded on every
            corner.
          </p>
        </DrawerBody>
        <SheetActions confirm="Done" />
      </DrawerContent>
    </Drawer>
  );
}

function WithForm() {
  return (
    <Drawer showSwipeHandle>
      <DrawerTrigger render={<Button />}>Add contact</DrawerTrigger>
      <DrawerContent showCloseButton className="mx-auto max-w-[420px]">
        <DrawerHeader>
          <DrawerTitle>New contact</DrawerTitle>
          <DrawerDescription>Who should we add to your team?</DrawerDescription>
        </DrawerHeader>
        <DrawerBody className="flex flex-col gap-4">
          <div className="flex flex-col gap-1.5">
            <Label htmlFor="drawer-name">Name</Label>
            <Input id="drawer-name" placeholder="Jane Doe" />
          </div>
          <div className="flex flex-col gap-1.5">
            <Label htmlFor="drawer-email">Email</Label>
            <Input
              id="drawer-email"
              type="email"
              placeholder="jane@example.com"
            />
          </div>
        </DrawerBody>
        <SheetActions confirm="Add" />
      </DrawerContent>
    </Drawer>
  );
}

function Nested() {
  return (
    <Drawer showSwipeHandle>
      <DrawerTrigger render={<Button variant="secondary" />}>
        Nested sheets
      </DrawerTrigger>
      <DrawerContent showCloseButton>
        <DrawerHeader>
          <DrawerTitle>Account</DrawerTitle>
          <DrawerDescription>
            Open a second sheet on top of this one.
          </DrawerDescription>
        </DrawerHeader>
        <DrawerFooter className="justify-start">
          <Drawer showSwipeHandle>
            <DrawerTrigger render={<Button />}>Security settings</DrawerTrigger>
            <DrawerContent showCloseButton>
              <DrawerHeader>
                <DrawerTitle>Security</DrawerTitle>
                <DrawerDescription>
                  The sheet below steps back while this one is open.
                </DrawerDescription>
              </DrawerHeader>
              <SheetActions confirm="Done" />
            </DrawerContent>
          </Drawer>
        </DrawerFooter>
      </DrawerContent>
    </Drawer>
  );
}

export const stories: StoryFile = {
  description:
    "A swipeable sheet with a grab handle, snap points, and nesting (HeroUI Sheet).",
  stories: [
    { name: "Default", render: Basic },
    { name: "Placement", render: Placements },
    { name: "Snap points", render: SnapPoints },
    { name: "Backdrop variants", render: Backdrops },
    { name: "Detached", render: Detached },
    { name: "With form", render: WithForm },
    { name: "Nested", render: Nested },
  ],
};
