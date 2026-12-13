import { EllipsisIcon, SettingsIcon } from "lucide-react";
import type { StoryFile } from "@/components/storyboard/types";
import { Avatar, AvatarFallback, AvatarImage } from "@/components/ui/avatar";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import {
  Popover,
  PopoverContent,
  PopoverDescription,
  PopoverHeader,
  PopoverTitle,
  PopoverTrigger,
} from "@/components/ui/popover";

const SIDES = ["top", "left", "right", "bottom"] as const;

function Basic() {
  return (
    <Popover>
      <PopoverTrigger render={<Button />}>Click me</PopoverTrigger>
      <PopoverContent className="w-auto max-w-64">
        <PopoverHeader>
          <PopoverTitle>Popover Title</PopoverTitle>
          <PopoverDescription>
            This is the popover content. You can put any content here.
          </PopoverDescription>
        </PopoverHeader>
      </PopoverContent>
    </Popover>
  );
}

function WithArrow() {
  return (
    <>
      <Popover>
        <PopoverTrigger render={<Button variant="secondary" />}>
          With Arrow
        </PopoverTrigger>
        <PopoverContent showArrow className="w-auto max-w-64">
          <PopoverHeader>
            <PopoverTitle>Popover with Arrow</PopoverTitle>
            <PopoverDescription>
              The arrow shows which element triggered the popover.
            </PopoverDescription>
          </PopoverHeader>
        </PopoverContent>
      </Popover>
      <Popover>
        <PopoverTrigger
          render={
            <Button size="icon" variant="tertiary" aria-label="More options" />
          }
        >
          <EllipsisIcon />
        </PopoverTrigger>
        <PopoverContent showArrow sideOffset={10} className="w-auto max-w-64">
          <PopoverHeader>
            <PopoverTitle>Popover with Arrow</PopoverTitle>
            <PopoverDescription>
              The arrow shows which element triggered the popover.
            </PopoverDescription>
          </PopoverHeader>
        </PopoverContent>
      </Popover>
    </>
  );
}

function Placements() {
  return SIDES.map((side) => (
    <Popover key={side}>
      <PopoverTrigger render={<Button variant="secondary" />}>
        {side.charAt(0).toUpperCase() + side.slice(1)}
      </PopoverTrigger>
      <PopoverContent side={side} showArrow className="w-auto">
        <p className="text-sm">Popover on {side}</p>
      </PopoverContent>
    </Popover>
  ));
}

function Interactive() {
  return (
    <Popover>
      <PopoverTrigger
        render={
          <Button
            variant="ghost"
            className="h-auto gap-2 rounded-xl px-2 py-1"
          />
        }
      >
        <Avatar size="sm">
          <AvatarImage
            alt="Sarah Johnson"
            src="https://img.heroui.chat/image/avatar?w=400&h=400&u=1"
          />
          <AvatarFallback>SJ</AvatarFallback>
        </Avatar>
        <span className="flex flex-col items-start">
          <span className="text-sm font-medium">Sarah Johnson</span>
          <span className="text-xs text-muted-foreground">@sarahj</span>
        </span>
      </PopoverTrigger>
      <PopoverContent className="w-auto max-w-64">
        <PopoverHeader>
          <PopoverTitle>Sarah Johnson</PopoverTitle>
          <PopoverDescription>
            Product designer at HeroUI. Loves typography, motion, and good
            coffee.
          </PopoverDescription>
        </PopoverHeader>
        <Button size="sm" className="w-full">
          Follow
        </Button>
      </PopoverContent>
    </Popover>
  );
}

function WithForm() {
  return (
    <Popover>
      <PopoverTrigger render={<Button variant="secondary" />}>
        <SettingsIcon />
        Dimensions
      </PopoverTrigger>
      <PopoverContent className="w-72">
        <PopoverHeader>
          <PopoverTitle>Dimensions</PopoverTitle>
          <PopoverDescription>
            Set the dimensions for the layer.
          </PopoverDescription>
        </PopoverHeader>
        <div className="grid grid-cols-[5rem_1fr] items-center gap-3">
          <Label htmlFor="popover-width">Width</Label>
          <Input id="popover-width" defaultValue="100%" />
          <Label htmlFor="popover-height">Height</Label>
          <Input id="popover-height" defaultValue="25px" />
        </div>
      </PopoverContent>
    </Popover>
  );
}

export const stories: StoryFile = {
  description: "Floating content anchored to a trigger, opened on click.",
  stories: [
    { name: "Default", render: Basic },
    { name: "With arrow", render: WithArrow },
    { name: "Placement", render: Placements },
    { name: "Interactive content", render: Interactive },
    { name: "With form", render: WithForm },
  ],
};
