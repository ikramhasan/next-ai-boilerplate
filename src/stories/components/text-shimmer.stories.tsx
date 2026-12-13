import type { StoryFile } from "@/components/storyboard/types";
import { TextShimmer } from "@/components/ui/text-shimmer";

export const stories: StoryFile = {
  description:
    "Animated shimmer text for streaming, thinking, and loading labels.",
  stories: [
    {
      name: "Usage",
      description:
        "Short labels that show active generation or background work.",
      render: () => (
        <div className="flex flex-col gap-4 text-sm">
          <TextShimmer>Thinking...</TextShimmer>
          <TextShimmer>Generating response...</TextShimmer>
        </div>
      ),
    },
    {
      name: "Color",
      description:
        "The sweep uses the text color, so color utilities keep it visible.",
      render: () => (
        <div className="flex flex-col gap-4 text-sm">
          <TextShimmer className="text-muted-foreground">
            Searching 12 sources...
          </TextShimmer>
          <TextShimmer className="text-primary">
            Running the agent...
          </TextShimmer>
          <TextShimmer className="text-base font-medium">
            Drafting the release notes...
          </TextShimmer>
        </div>
      ),
    },
  ],
};
