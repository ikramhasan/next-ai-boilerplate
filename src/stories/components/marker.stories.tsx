import {
  ArchiveIcon,
  CpuIcon,
  GitBranchIcon,
  InfoIcon,
  SparklesIcon,
} from "lucide-react";
import type { StoryFile } from "@/components/storyboard/types";
import { Bubble, BubbleContent } from "@/components/ui/bubble";
import { Marker, MarkerContent, MarkerIcon } from "@/components/ui/marker";
import { Message, MessageContent } from "@/components/ui/message";

export const stories: StoryFile = {
  description:
    "An inline notice in a conversation: a model switch, a date divider, or a compacted history.",
  layout: "padded",
  stories: [
    {
      name: "Default",
      render: () => (
        <>
          <Marker>
            <MarkerIcon>
              <CpuIcon />
            </MarkerIcon>
            <MarkerContent>Switched to GPT-4o mini</MarkerContent>
          </Marker>
          <Marker>
            <MarkerIcon>
              <InfoIcon />
            </MarkerIcon>
            <MarkerContent>
              Memory is off for this chat. <a href="#settings">Manage memory</a>
            </MarkerContent>
          </Marker>
        </>
      ),
    },
    {
      name: "Separator",
      description: "A divider with centered text, such as a date.",
      render: () => (
        <>
          <Marker variant="separator">
            <MarkerContent>Today</MarkerContent>
          </Marker>
          <Marker variant="separator">
            <MarkerIcon>
              <ArchiveIcon />
            </MarkerIcon>
            <MarkerContent>Earlier messages were summarized</MarkerContent>
          </Marker>
        </>
      ),
    },
    {
      name: "Border",
      render: () => (
        <Marker variant="border">
          <MarkerIcon>
            <GitBranchIcon />
          </MarkerIcon>
          <MarkerContent>Branched from “Pricing page copy”</MarkerContent>
        </Marker>
      ),
    },
    {
      name: "As a link",
      description: "The whole marker rendered as a link.",
      render: () => (
        <Marker render={<a href="#thread" />}>
          <MarkerIcon>
            <SparklesIcon />
          </MarkerIcon>
          <MarkerContent>Continued from a previous conversation</MarkerContent>
        </Marker>
      ),
    },
    {
      name: "In a conversation",
      render: () => (
        <div className="flex flex-col gap-8 rounded-2xl bg-background px-4 py-8">
          <Message align="end">
            <MessageContent>
              <Bubble align="end">
                <BubbleContent>Write a tagline for our launch.</BubbleContent>
              </Bubble>
            </MessageContent>
          </Message>
          <Marker variant="separator">
            <MarkerIcon>
              <CpuIcon />
            </MarkerIcon>
            <MarkerContent>Switched to GPT-4o</MarkerContent>
          </Marker>
          <Message>
            <MessageContent>
              “Ship the idea, not the boilerplate.” It keeps the focus on what
              your users build.
            </MessageContent>
          </Message>
        </div>
      ),
    },
  ],
};
