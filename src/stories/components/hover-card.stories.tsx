import type { StoryFile } from "@/components/storyboard/types";
import { Avatar, AvatarFallback, AvatarImage } from "@/components/ui/avatar";
import { Button } from "@/components/ui/button";
import {
  HoverCard,
  HoverCardContent,
  HoverCardTrigger,
} from "@/components/ui/hover-card";

const SIDES = ["top", "bottom", "left", "right"] as const;

function ProfileTrigger({ label = "@hero_ui" }: { label?: string }) {
  return (
    <HoverCardTrigger
      href="https://x.com/hero_ui"
      className="font-medium underline decoration-separator-tertiary decoration-[1.5px] underline-offset-4"
    >
      {label}
    </HoverCardTrigger>
  );
}

function Profile() {
  return (
    <>
      <div className="flex items-center gap-3">
        <Avatar size="sm">
          <AvatarImage
            alt="HeroUI"
            src="https://heroui-assets.nyc3.cdn.digitaloceanspaces.com/docs/heroui_isotipo.png"
          />
          <AvatarFallback>H</AvatarFallback>
        </Avatar>
        <div className="flex flex-col items-start justify-center">
          <span className="text-sm leading-4 font-semibold">HeroUI</span>
          <span className="text-sm tracking-tight text-muted-foreground">
            @hero_ui
          </span>
        </div>
      </div>
      <p className="mt-3 pl-px text-sm font-medium">
        Building the future of UI for web &amp; mobile.
        <br />🚀 (YC S24)
      </p>
      <div className="mt-3 flex gap-2">
        <div className="flex gap-1">
          <p className="text-sm font-semibold">4</p>
          <p className="text-sm text-muted-foreground">Following</p>
        </div>
        <div className="flex gap-1">
          <p className="text-sm font-semibold">97.1K</p>
          <p className="text-sm text-muted-foreground">Followers</p>
        </div>
      </div>
    </>
  );
}

function Basic() {
  return (
    <p className="text-sm">
      Check out{" "}
      <HoverCard>
        <ProfileTrigger />
        <HoverCardContent>
          <Profile />
        </HoverCardContent>
      </HoverCard>{" "}
      for beautiful React components.
    </p>
  );
}

function WithArrow() {
  return (
    <p className="text-sm">
      Hover over{" "}
      <HoverCard>
        <ProfileTrigger />
        <HoverCardContent showArrow>
          <Profile />
        </HoverCardContent>
      </HoverCard>{" "}
      to see a preview with an arrow.
    </p>
  );
}

function Placements() {
  return SIDES.map((side) => (
    <HoverCard key={side}>
      <HoverCardTrigger render={<Button variant="secondary" />}>
        {side.charAt(0).toUpperCase() + side.slice(1)}
      </HoverCardTrigger>
      <HoverCardContent side={side} showArrow>
        <p className="text-sm">Hover card on {side}</p>
      </HoverCardContent>
    </HoverCard>
  ));
}

function CustomDelays() {
  return (
    <>
      <HoverCard>
        <HoverCardTrigger
          delay={0}
          closeDelay={0}
          render={<Button variant="secondary" />}
        >
          Instant
        </HoverCardTrigger>
        <HoverCardContent>
          <p className="text-sm">Opens and closes without a delay.</p>
        </HoverCardContent>
      </HoverCard>
      <HoverCard>
        <HoverCardTrigger render={<Button variant="secondary" />}>
          Default (700ms)
        </HoverCardTrigger>
        <HoverCardContent>
          <p className="text-sm">Opens after 700ms, closes after 300ms.</p>
        </HoverCardContent>
      </HoverCard>
      <HoverCard>
        <HoverCardTrigger
          delay={1500}
          closeDelay={800}
          render={<Button variant="secondary" />}
        >
          Slow (1500ms)
        </HoverCardTrigger>
        <HoverCardContent>
          <p className="text-sm">Opens after 1500ms, closes after 800ms.</p>
        </HoverCardContent>
      </HoverCard>
    </>
  );
}

export const stories: StoryFile = {
  description:
    "A card that previews content when the pointer rests on a link (HeroUI Pro).",
  stories: [
    { name: "Default", render: Basic },
    { name: "With arrow", render: WithArrow },
    { name: "Placement", render: Placements },
    { name: "Custom delays", render: CustomDelays },
  ],
};
