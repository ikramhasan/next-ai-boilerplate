import type { StoryFile } from "@/components/storyboard/types";
import {
  ChatLoaderDots,
  ChatLoaderPulse,
  ChatLoaderSkeleton,
  ChatLoaderSkeletonAvatar,
  ChatLoaderSkeletonBlock,
  ChatLoaderSkeletonLine,
  ChatLoaderSpinner,
} from "@/components/ui/chat-loader";

export const stories: StoryFile = {
  description: "Placeholders shown while assistant responses load.",
  stories: [
    {
      name: "Usage",
      description:
        "The deprecated dots, pulse, and spinner loaders, and the message skeleton.",
      render: () => (
        <div className="flex w-[420px] max-w-full flex-col gap-8">
          <div className="flex items-center gap-3">
            <span className="text-sm text-muted-foreground">Dots</span>
            <ChatLoaderDots />
          </div>
          <div className="flex items-center gap-3">
            <span className="text-sm text-muted-foreground">Pulse</span>
            <ChatLoaderPulse />
          </div>
          <div className="flex items-center gap-3">
            <span className="text-sm text-muted-foreground">Spinner</span>
            <ChatLoaderSpinner />
          </div>
          <ChatLoaderSkeleton label="Loading the assistant's reply" />
        </div>
      ),
    },
    {
      name: "Skeleton sizes",
      description: "sm, md, and lg avatars and lines.",
      render: () => (
        <div className="flex w-[420px] max-w-full flex-col gap-8">
          {(["sm", "md", "lg"] as const).map((size) => (
            <ChatLoaderSkeleton key={size} size={size} />
          ))}
        </div>
      ),
    },
    {
      name: "Composed skeleton",
      description:
        "The skeleton parts, composed into a thread: an assistant reply without an avatar, then a longer one.",
      render: () => (
        <div className="flex w-[420px] max-w-full flex-col gap-6">
          <ChatLoaderSkeleton label="Loading the conversation">
            <ChatLoaderSkeletonBlock>
              <ChatLoaderSkeletonLine />
              <ChatLoaderSkeletonLine />
            </ChatLoaderSkeletonBlock>
          </ChatLoaderSkeleton>
          <ChatLoaderSkeleton>
            <ChatLoaderSkeletonAvatar />
            <ChatLoaderSkeletonBlock>
              <ChatLoaderSkeletonLine />
              <ChatLoaderSkeletonLine />
              <ChatLoaderSkeletonLine />
              <ChatLoaderSkeletonLine className="w-1/2" />
            </ChatLoaderSkeletonBlock>
          </ChatLoaderSkeleton>
        </div>
      ),
    },
  ],
};
