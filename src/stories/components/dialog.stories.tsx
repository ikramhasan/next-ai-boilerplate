import { RocketIcon, UserIcon } from "lucide-react";
import { useState } from "react";
import type { StoryFile } from "@/components/storyboard/types";
import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogBody,
  DialogClose,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogIcon,
  DialogTitle,
  DialogTrigger,
} from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";

const NUMBERS = Array.from({ length: 30 }, (_, i) => i + 1);

const SIZES = ["xs", "sm", "md", "lg", "cover", "full"] as const;
const PLACEMENTS = ["auto", "top", "center", "bottom"] as const;
const BACKDROPS = ["opaque", "blur", "transparent"] as const;

const capitalize = (value: string) =>
  value.charAt(0).toUpperCase() + value.slice(1);

function Basic() {
  return (
    <Dialog>
      <DialogTrigger render={<Button variant="secondary" />}>
        Open Modal
      </DialogTrigger>
      <DialogContent className="sm:max-w-[360px]">
        <DialogHeader>
          <DialogIcon>
            <RocketIcon />
          </DialogIcon>
          <DialogTitle>Welcome to HeroUI</DialogTitle>
        </DialogHeader>
        <DialogBody>
          <p>
            A beautiful, fast, and modern React UI library for building
            accessible and customizable web applications with ease.
          </p>
        </DialogBody>
        <DialogFooter>
          <DialogClose render={<Button className="w-full" />}>
            Continue
          </DialogClose>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

function Sizes() {
  return SIZES.map((size) => (
    <Dialog key={size}>
      <DialogTrigger render={<Button variant="secondary" />}>
        {capitalize(size)}
      </DialogTrigger>
      <DialogContent size={size}>
        <DialogHeader>
          <DialogIcon>
            <RocketIcon />
          </DialogIcon>
          <DialogTitle>Size: {capitalize(size)}</DialogTitle>
        </DialogHeader>
        <DialogBody>
          <p>
            This modal uses the <code>{size}</code> size. On phones every size
            is close to full width; on larger screens each size caps the width
            differently.
          </p>
        </DialogBody>
        <DialogFooter>
          <DialogClose render={<Button variant="secondary" />}>
            Cancel
          </DialogClose>
          <DialogClose render={<Button />}>Confirm</DialogClose>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  ));
}

function Placements() {
  return PLACEMENTS.map((placement) => (
    <Dialog key={placement}>
      <DialogTrigger render={<Button variant="secondary" />}>
        {capitalize(placement)}
      </DialogTrigger>
      <DialogContent placement={placement} className="sm:max-w-[360px]">
        <DialogHeader>
          <DialogIcon>
            <RocketIcon />
          </DialogIcon>
          <DialogTitle>Placement: {capitalize(placement)}</DialogTitle>
        </DialogHeader>
        <DialogBody>
          <p>
            This modal uses the <code>{placement}</code> placement. Try each one
            to see where the modal docks and how it enters.
          </p>
        </DialogBody>
        <DialogFooter>
          <DialogClose render={<Button className="w-full" />}>
            Continue
          </DialogClose>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  ));
}

function ScrollBehavior() {
  return (["inside", "outside"] as const).map((scroll) => (
    <Dialog key={scroll}>
      <DialogTrigger render={<Button variant="secondary" />}>
        Scroll {scroll}
      </DialogTrigger>
      <DialogContent scroll={scroll} className="sm:max-w-[360px]">
        <DialogHeader>
          <DialogTitle>Scroll: {capitalize(scroll)}</DialogTitle>
          <DialogDescription>
            Inside keeps the content scrolling within the modal; outside scrolls
            the whole modal with the page.
          </DialogDescription>
        </DialogHeader>
        <DialogBody>
          {NUMBERS.slice(0, 30).map((n) => (
            <p key={n} className="mb-3">
              Paragraph {n}: Lorem ipsum dolor sit amet, consectetur adipiscing
              elit. Nullam pulvinar risus non risus hendrerit venenatis.
              Pellentesque sit amet hendrerit risus, sed porttitor quam.
            </p>
          ))}
        </DialogBody>
        <DialogFooter>
          <DialogClose render={<Button variant="secondary" />}>
            Cancel
          </DialogClose>
          <DialogClose render={<Button />}>Confirm</DialogClose>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  ));
}

function Backdrops() {
  return BACKDROPS.map((backdrop) => (
    <Dialog key={backdrop}>
      <DialogTrigger render={<Button variant="secondary" />}>
        {capitalize(backdrop)}
      </DialogTrigger>
      <DialogContent backdrop={backdrop} className="sm:max-w-[360px]">
        <DialogHeader>
          <DialogIcon>
            <RocketIcon />
          </DialogIcon>
          <DialogTitle>Backdrop: {capitalize(backdrop)}</DialogTitle>
        </DialogHeader>
        <DialogBody>
          <p>
            The <code>{backdrop}</code> backdrop sets how much of the page shows
            behind the modal.
          </p>
        </DialogBody>
        <DialogFooter>
          <DialogClose render={<Button className="w-full" />}>
            Continue
          </DialogClose>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  ));
}

function WithForm() {
  return (
    <Dialog>
      <DialogTrigger render={<Button />}>Edit profile</DialogTrigger>
      <DialogContent className="sm:max-w-[400px]">
        <DialogHeader>
          <DialogIcon className="bg-primary-soft text-primary-soft-foreground">
            <UserIcon />
          </DialogIcon>
          <DialogTitle>Edit profile</DialogTitle>
          <DialogDescription>
            Update your details. Click save when you're done.
          </DialogDescription>
        </DialogHeader>
        <DialogBody className="flex flex-col gap-4">
          <div className="flex flex-col gap-1.5">
            <Label htmlFor="dialog-name">Name</Label>
            <Input id="dialog-name" defaultValue="Jane Doe" />
          </div>
          <div className="flex flex-col gap-1.5">
            <Label htmlFor="dialog-email">Email</Label>
            <Input
              id="dialog-email"
              type="email"
              defaultValue="jane@example.com"
            />
          </div>
        </DialogBody>
        <DialogFooter>
          <DialogClose render={<Button variant="tertiary" />}>
            Cancel
          </DialogClose>
          <DialogClose render={<Button />}>Save changes</DialogClose>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

function Controlled() {
  const [open, setOpen] = useState(false);

  return (
    <div className="flex flex-col items-center gap-3">
      <p className="text-sm text-muted-foreground">
        The modal is {open ? "open" : "closed"}.
      </p>
      <Button variant="secondary" onClick={() => setOpen(true)}>
        Open modal
      </Button>
      <Dialog open={open} onOpenChange={setOpen}>
        <DialogContent className="sm:max-w-[360px]">
          <DialogHeader>
            <DialogTitle>Controlled modal</DialogTitle>
          </DialogHeader>
          <DialogBody>
            <p>Its open state lives in the parent component.</p>
          </DialogBody>
          <DialogFooter showCloseButton>
            <Button onClick={() => setOpen(false)}>Done</Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  );
}

export const stories: StoryFile = {
  description:
    "A modal window over the page for focused tasks and important content.",
  stories: [
    { name: "Default", render: Basic },
    { name: "Sizes", render: Sizes },
    { name: "Placement", render: Placements },
    { name: "Scroll behavior", render: ScrollBehavior },
    { name: "Backdrop variants", render: Backdrops },
    { name: "With form", render: WithForm },
    { name: "Controlled", render: Controlled },
  ],
};
