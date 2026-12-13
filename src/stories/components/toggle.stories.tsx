import { BookmarkIcon, HeartIcon } from "lucide-react";
import { useState } from "react";
import type { StoryFile } from "@/components/storyboard/types";
import { Toggle } from "@/components/ui/toggle";

function ControlledToggle() {
  const [pressed, setPressed] = useState(false);

  return (
    <div className="flex flex-col gap-4">
      <Toggle pressed={pressed} onPressedChange={setPressed}>
        <HeartIcon className={pressed ? "fill-current" : undefined} />
        {pressed ? "Liked" : "Like"}
      </Toggle>
      <p className="text-sm text-muted-foreground">
        Status:{" "}
        <span className="font-medium">
          {pressed ? "Selected" : "Not selected"}
        </span>
      </p>
    </div>
  );
}

export const stories: StoryFile = {
  description: "A button that switches between an on and an off state.",
  stories: [
    {
      name: "Usage",
      render: () => (
        <Toggle>
          <HeartIcon />
          Like
        </Toggle>
      ),
    },
    {
      name: "Variants",
      render: () => (
        <>
          <Toggle>
            <HeartIcon />
            Default
          </Toggle>
          <Toggle variant="ghost">
            <HeartIcon />
            Ghost
          </Toggle>
          <Toggle variant="outline">
            <HeartIcon />
            Outline
          </Toggle>
        </>
      ),
    },
    {
      name: "Icon only",
      render: () => (
        <>
          <Toggle size="icon" aria-label="Like">
            <HeartIcon />
          </Toggle>
          <Toggle size="icon" variant="ghost" aria-label="Bookmark">
            <BookmarkIcon />
          </Toggle>
        </>
      ),
    },
    {
      name: "Sizes",
      render: () => (
        <div className="flex flex-col items-center gap-6">
          <div className="flex items-center gap-3">
            <Toggle size="sm">
              <HeartIcon />
              Small
            </Toggle>
            <Toggle>
              <HeartIcon />
              Medium
            </Toggle>
            <Toggle size="lg">
              <HeartIcon />
              Large
            </Toggle>
          </div>
          <div className="flex items-center gap-3">
            <Toggle size="icon-sm" aria-label="Like">
              <HeartIcon />
            </Toggle>
            <Toggle size="icon" aria-label="Like">
              <HeartIcon />
            </Toggle>
            <Toggle size="icon-lg" aria-label="Like">
              <HeartIcon />
            </Toggle>
          </div>
        </div>
      ),
    },
    {
      name: "Disabled",
      render: () => (
        <>
          <Toggle disabled>
            <HeartIcon />
            Like
          </Toggle>
          <Toggle defaultPressed disabled>
            <HeartIcon className="fill-current" />
            Like
          </Toggle>
        </>
      ),
    },
    {
      name: "Controlled",
      render: ControlledToggle,
    },
  ],
};
