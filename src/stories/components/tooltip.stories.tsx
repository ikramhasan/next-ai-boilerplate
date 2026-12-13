import { InfoIcon } from "lucide-react";
import type { ReactNode } from "react";
import type { StoryFile } from "@/components/storyboard/types";
import { Button } from "@/components/ui/button";
import { Kbd } from "@/components/ui/kbd";
import {
  Tooltip,
  TooltipContent,
  TooltipProvider,
  TooltipTrigger,
} from "@/components/ui/tooltip";

const SIDES = ["top", "left", "right", "bottom"] as const;

// The docs examples open at once; the app-wide default delay is 1500ms.
function Instant({ children }: { children: ReactNode }) {
  return <TooltipProvider delay={0}>{children}</TooltipProvider>;
}

function Basic() {
  return (
    <Instant>
      <Tooltip>
        <TooltipTrigger render={<Button variant="secondary" />}>
          Hover me
        </TooltipTrigger>
        <TooltipContent>
          <p>This is a tooltip</p>
        </TooltipContent>
      </Tooltip>
      <Tooltip>
        <TooltipTrigger
          render={
            <Button
              size="icon"
              variant="tertiary"
              aria-label="More information"
            />
          }
        >
          <InfoIcon />
        </TooltipTrigger>
        <TooltipContent>
          <p>More information</p>
        </TooltipContent>
      </Tooltip>
    </Instant>
  );
}

function WithArrow() {
  return (
    <Instant>
      <Tooltip>
        <TooltipTrigger render={<Button variant="secondary" />}>
          With Arrow
        </TooltipTrigger>
        <TooltipContent showArrow>
          <p>Tooltip with arrow indicator</p>
        </TooltipContent>
      </Tooltip>
      <Tooltip>
        <TooltipTrigger render={<Button />}>Custom Offset</TooltipTrigger>
        <TooltipContent showArrow sideOffset={12}>
          <p>Custom offset from trigger</p>
        </TooltipContent>
      </Tooltip>
    </Instant>
  );
}

function Placements() {
  return (
    <Instant>
      {SIDES.map((side) => (
        <Tooltip key={side}>
          <TooltipTrigger render={<Button variant="secondary" />}>
            {side.charAt(0).toUpperCase() + side.slice(1)}
          </TooltipTrigger>
          <TooltipContent side={side} showArrow>
            <p>Tooltip on {side}</p>
          </TooltipContent>
        </Tooltip>
      ))}
    </Instant>
  );
}

function WithShortcut() {
  return (
    <Instant>
      <Tooltip>
        <TooltipTrigger render={<Button variant="secondary" />}>
          Save
        </TooltipTrigger>
        <TooltipContent>
          Save changes <Kbd>⌘S</Kbd>
        </TooltipContent>
      </Tooltip>
    </Instant>
  );
}

function DefaultDelay() {
  return (
    <Tooltip>
      <TooltipTrigger render={<Button variant="secondary" />}>
        Hover and wait
      </TooltipTrigger>
      <TooltipContent>
        <p>Opened after 1500ms, closes 500ms after you leave</p>
      </TooltipContent>
    </Tooltip>
  );
}

export const stories: StoryFile = {
  description:
    "A short label that appears when the user hovers or focuses an element.",
  stories: [
    { name: "Default", render: Basic },
    { name: "With arrow", render: WithArrow },
    { name: "Placement", render: Placements },
    { name: "With shortcut", render: WithShortcut },
    { name: "Default delay", render: DefaultDelay },
  ],
};
