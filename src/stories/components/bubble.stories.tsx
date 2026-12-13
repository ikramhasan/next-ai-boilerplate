import { ArrowUpRightIcon } from "lucide-react";
import { useState } from "react";
import type { StoryFile } from "@/components/storyboard/types";
import {
  Bubble,
  BubbleContent,
  BubbleGroup,
  BubbleReactions,
} from "@/components/ui/bubble";
import { Button } from "@/components/ui/button";

const VARIANTS = [
  ["default", "Default"],
  ["primary", "Primary"],
  ["secondary", "Secondary"],
  ["muted", "Muted"],
  ["tinted", "Tinted"],
  ["outline", "Outline"],
  ["ghost", "Ghost"],
  ["destructive", "Destructive"],
] as const;

const SUGGESTIONS = [
  "Summarize this document",
  "Draft a launch announcement",
  "Explain this error",
];

function SuggestionsStory() {
  const [picked, setPicked] = useState<string | null>(null);

  return (
    <div className="flex flex-col items-end gap-2">
      {SUGGESTIONS.map((suggestion) => (
        <Bubble key={suggestion} align="end" variant="outline">
          <BubbleContent
            render={<button type="button" />}
            onClick={() => setPicked(suggestion)}
          >
            {suggestion}
            <ArrowUpRightIcon className="ms-1.5 inline size-3.5 align-[-2px] text-muted-foreground" />
          </BubbleContent>
        </Bubble>
      ))}
      <p className="text-sm text-muted-foreground">
        {picked ? `Sent “${picked}”` : "Pick a suggestion."}
      </p>
    </div>
  );
}

function ReactionsStory() {
  const [liked, setLiked] = useState(true);

  return (
    <div className="flex w-full flex-col gap-8 py-2">
      <Bubble align="end">
        <BubbleContent>Can we ship the redesign on Friday?</BubbleContent>
        <BubbleReactions align="start">
          <span role="img" aria-label="Eyes">
            👀
          </span>
        </BubbleReactions>
      </Bubble>
      <Bubble variant="secondary">
        <BubbleContent>
          Yes. QA signed off this morning, and the release notes are drafted.
        </BubbleContent>
        <BubbleReactions>
          <Button
            size="icon-xs"
            variant="ghost"
            aria-label={liked ? "Remove thumbs up" : "Add thumbs up"}
            aria-pressed={liked}
            className="w-auto gap-1 rounded-full px-2 tabular-nums md:w-auto"
            onClick={() => setLiked((value) => !value)}
          >
            <span aria-hidden="true">👍</span>
            {liked ? 2 : 1}
          </Button>
        </BubbleReactions>
      </Bubble>
    </div>
  );
}

export const stories: StoryFile = {
  description:
    "A chat message bubble. The default matches HeroUI's user bubble: a 16px-radius `default` fill.",
  layout: "padded",
  stories: [
    {
      name: "Default",
      render: () => (
        <Bubble align="end">
          <BubbleContent>
            Can you explain how compound components help AI chat UIs stay
            SDK-agnostic?
          </BubbleContent>
        </Bubble>
      ),
    },
    {
      name: "Variants",
      render: () =>
        VARIANTS.map(([variant, label]) => (
          <Bubble key={variant} variant={variant}>
            <BubbleContent>
              {label}: what changed in Tailwind CSS v4.0?
            </BubbleContent>
          </Bubble>
        )),
    },
    {
      name: "Alignment",
      render: () => (
        <>
          <Bubble>
            <BubbleContent>Start-aligned, for the other side.</BubbleContent>
          </Bubble>
          <Bubble align="end">
            <BubbleContent>End-aligned, for your own messages.</BubbleContent>
          </Bubble>
        </>
      ),
    },
    {
      name: "Group",
      description: "Consecutive bubbles from one sender.",
      render: () => (
        <BubbleGroup className="items-end">
          <Bubble align="end">
            <BubbleContent>Two things before the demo:</BubbleContent>
          </Bubble>
          <Bubble align="end">
            <BubbleContent>
              Rename the workspace to “Acme Labs” and invite Priya as an admin.
            </BubbleContent>
          </Bubble>
        </BubbleGroup>
      ),
    },
    {
      name: "Long content",
      description: "Bubbles grow to the column width and wrap long words.",
      render: () => (
        <Bubble align="end">
          <BubbleContent>
            Please review
            https://example.com/a-very-long-link/with/many/segments/that/keeps/going/and/going
            and tell me whether the onboarding copy reads well on a small phone
            screen.
          </BubbleContent>
        </Bubble>
      ),
    },
    {
      name: "Suggestions",
      description:
        "Bubbles rendered as buttons get a hover fill and the focus ring.",
      render: SuggestionsStory,
    },
    {
      name: "Reactions",
      render: ReactionsStory,
    },
  ],
};
