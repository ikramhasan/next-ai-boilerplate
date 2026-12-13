import {
  BugIcon,
  CalendarCheckIcon,
  FileTextIcon,
  LightbulbIcon,
  MailIcon,
  MessageSquareReplyIcon,
} from "lucide-react";
import type { StoryFile } from "@/components/storyboard/types";
import { Badge } from "@/components/ui/badge";
import {
  PromptSuggestion,
  PromptSuggestionDescription,
  PromptSuggestionGroup,
  PromptSuggestionHeader,
  PromptSuggestionItem,
  PromptSuggestionItemDescription,
  PromptSuggestionItemFooter,
  PromptSuggestionItemHeader,
  PromptSuggestionItemIcon,
  PromptSuggestionItemMeta,
  PromptSuggestionItems,
  PromptSuggestionItemTags,
  PromptSuggestionItemTitle,
  PromptSuggestionTitle,
} from "@/components/ui/prompt-suggestion";
import { toast } from "@/components/ui/toast";

const PROMPTS = [
  { text: "Draft a weekly project update email for my team", icon: MailIcon },
  {
    text: "Summarize this meeting transcript into action items",
    icon: FileTextIcon,
  },
  { text: "Help me plan a product launch checklist", icon: CalendarCheckIcon },
  {
    text: "Write a friendly reply to a customer support ticket",
    icon: MessageSquareReplyIcon,
  },
  {
    text: "Brainstorm names for a developer tools startup",
    icon: LightbulbIcon,
  },
  { text: "Explain this error message in plain language", icon: BugIcon },
] as const;

const WORK_CARDS = [
  {
    title: "Weekly project update",
    description: "Turn rough notes into a clear weekly update.",
  },
  {
    title: "Meeting summary",
    description: "Capture decisions, owners, and next steps.",
  },
  {
    title: "Launch planning",
    description: "Outline milestones, risks, and launch tasks.",
  },
] as const;

const DETAILED_CARDS = [
  {
    title: "Analyze churn drivers",
    description:
      "Find the accounts most likely to cancel and what they have in common.",
    icon: LightbulbIcon,
    tags: ["Analytics", "CSV"],
    meta: "Claude Sonnet",
  },
  {
    title: "Review a pull request",
    description: "Spot bugs, risky changes, and missing tests in a diff.",
    icon: BugIcon,
    tags: ["Code"],
    meta: "GPT-5",
  },
  {
    title: "Draft a launch email",
    description: "Write a short announcement for the new pricing plans.",
    icon: MailIcon,
    tags: ["Writing", "Marketing"],
    meta: "Claude Haiku",
  },
] as const;

function choose(prompt: string) {
  toast.add({ title: "Prompt selected", description: prompt });
}

function Usage() {
  return (
    <div className="mx-auto w-full max-w-[714px]">
      <PromptSuggestion>
        <PromptSuggestionHeader>
          <PromptSuggestionTitle>
            What do you want to work on?
          </PromptSuggestionTitle>
          <PromptSuggestionDescription>
            Ask a question or start from one of the suggestions below.
          </PromptSuggestionDescription>
        </PromptSuggestionHeader>
        <PromptSuggestionItems>
          {PROMPTS.map((prompt) => (
            <PromptSuggestionItem
              key={prompt.text}
              onClick={() => choose(prompt.text)}
            >
              {prompt.text}
            </PromptSuggestionItem>
          ))}
        </PromptSuggestionItems>
      </PromptSuggestion>
    </div>
  );
}

function Cards() {
  return (
    <div className="mx-auto w-full max-w-240">
      <PromptSuggestion variant="card">
        <PromptSuggestionHeader>
          <PromptSuggestionTitle>
            Starter prompts for everyday work
          </PromptSuggestionTitle>
          <PromptSuggestionDescription>
            Pick one to see what kinds of conversations this template is
            designed for.
          </PromptSuggestionDescription>
        </PromptSuggestionHeader>
        <PromptSuggestionGroup
          label="At work"
          description="Planning, updates, and stakeholder communication."
        >
          <PromptSuggestionItems>
            {WORK_CARDS.map((card) => (
              <PromptSuggestionItem
                key={card.title}
                onClick={() => choose(card.title)}
              >
                <PromptSuggestionItemHeader>
                  <PromptSuggestionItemTitle>
                    {card.title}
                  </PromptSuggestionItemTitle>
                  <PromptSuggestionItemDescription>
                    {card.description}
                  </PromptSuggestionItemDescription>
                </PromptSuggestionItemHeader>
              </PromptSuggestionItem>
            ))}
          </PromptSuggestionItems>
        </PromptSuggestionGroup>
      </PromptSuggestion>
    </div>
  );
}

function WithIcons() {
  return (
    <div className="mx-auto w-full max-w-[714px]">
      <PromptSuggestion>
        <PromptSuggestionItems>
          {PROMPTS.map((prompt) => (
            <PromptSuggestionItem
              key={prompt.text}
              onClick={() => choose(prompt.text)}
            >
              <prompt.icon />
              {prompt.text}
            </PromptSuggestionItem>
          ))}
        </PromptSuggestionItems>
      </PromptSuggestion>
    </div>
  );
}

function CardDetails() {
  return (
    <div className="mx-auto w-full max-w-240">
      <PromptSuggestion variant="card">
        <PromptSuggestionItems>
          {DETAILED_CARDS.map((card) => (
            <PromptSuggestionItem
              key={card.title}
              onClick={() => choose(card.title)}
            >
              <PromptSuggestionItemIcon>
                <card.icon />
              </PromptSuggestionItemIcon>
              <PromptSuggestionItemHeader>
                <PromptSuggestionItemTitle>
                  {card.title}
                </PromptSuggestionItemTitle>
                <PromptSuggestionItemDescription>
                  {card.description}
                </PromptSuggestionItemDescription>
              </PromptSuggestionItemHeader>
              <PromptSuggestionItemFooter>
                <PromptSuggestionItemTags>
                  {card.tags.map((tag) => (
                    <Badge key={tag} variant="secondary" size="sm">
                      {tag}
                    </Badge>
                  ))}
                </PromptSuggestionItemTags>
                <PromptSuggestionItemMeta>{card.meta}</PromptSuggestionItemMeta>
              </PromptSuggestionItemFooter>
            </PromptSuggestionItem>
          ))}
        </PromptSuggestionItems>
      </PromptSuggestion>
    </div>
  );
}

function States() {
  return (
    <div className="mx-auto w-full max-w-[714px]">
      <PromptSuggestion>
        <PromptSuggestionItems>
          <PromptSuggestionItem onClick={() => choose("Default")}>
            Default suggestion
          </PromptSuggestionItem>
          <PromptSuggestionItem disabled>
            Disabled suggestion
          </PromptSuggestionItem>
          <PromptSuggestionItem
            showEndIcon={false}
            onClick={() => choose("No arrow")}
          >
            Without the hover arrow
          </PromptSuggestionItem>
          <PromptSuggestionItem href="#prompt-suggestion-link">
            Rendered as a link
          </PromptSuggestionItem>
        </PromptSuggestionItems>
      </PromptSuggestion>
    </div>
  );
}

export const stories: StoryFile = {
  description:
    "Suggested prompts and starter actions for AI chat empty states, as pills or cards.",
  layout: "padded",
  stories: [
    {
      name: "Usage",
      description: "Pills under a header. Hover shows the arrow; press scales.",
      render: Usage,
    },
    {
      name: "Cards",
      description: '`variant="card"` in a labeled group.',
      render: Cards,
    },
    {
      name: "With icons",
      description: "A leading icon in each pill.",
      render: WithIcons,
    },
    {
      name: "Card details",
      description: "Cards with an icon, tags, and a meta line in the footer.",
      render: CardDetails,
    },
    {
      name: "States",
      description: "Disabled, without the arrow, and as a link.",
      render: States,
    },
  ],
};
