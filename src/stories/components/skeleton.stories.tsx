import type { StoryFile } from "@/components/storyboard/types";
import { Skeleton } from "@/components/ui/skeleton";

const ANIMATIONS = [
  ["Shimmer", "shimmer"],
  ["Pulse", "pulse"],
  ["None", "none"],
] as const;

export const stories: StoryFile = {
  description: "A placeholder shown while content loads.",
  stories: [
    {
      name: "Usage",
      render: () => (
        <div className="w-[250px] space-y-5 rounded-lg p-4">
          <Skeleton className="h-32 rounded-lg" />
          <div className="space-y-3">
            <Skeleton className="h-3 w-3/5 rounded-lg" />
            <Skeleton className="h-3 w-4/5 rounded-lg" />
            <Skeleton className="h-3 w-2/5 rounded-lg" />
          </div>
        </div>
      ),
    },
    {
      name: "Text content",
      layout: "padded",
      render: () => (
        <div className="w-full max-w-md space-y-3">
          <Skeleton className="h-4 w-full" />
          <Skeleton className="h-4 w-5/6" />
          <Skeleton className="h-4 w-4/6" />
          <Skeleton className="h-4 w-full" />
          <Skeleton className="h-4 w-3/6" />
        </div>
      ),
    },
    {
      name: "User profile",
      render: () => (
        <div className="flex items-center gap-3">
          <Skeleton className="size-10 shrink-0 rounded-full" />
          <div className="flex-1 space-y-2">
            <Skeleton className="h-3 w-36 rounded-lg" />
            <Skeleton className="h-3 w-24 rounded-lg" />
          </div>
        </div>
      ),
    },
    {
      name: "List items",
      layout: "padded",
      render: () => (
        <div className="w-full max-w-sm space-y-4">
          {[0, 1, 2].map((item) => (
            <div key={item} className="flex items-center gap-3">
              <Skeleton className="size-10 shrink-0 rounded-lg" />
              <div className="flex-1 space-y-2">
                <Skeleton className="h-3 w-full" />
                <Skeleton className="h-3 w-4/5" />
              </div>
            </div>
          ))}
        </div>
      ),
    },
    {
      name: "Grid",
      layout: "padded",
      render: () => (
        <div className="grid w-full max-w-xl grid-cols-3 gap-4">
          <Skeleton className="h-24 rounded-xl" />
          <Skeleton className="h-24 rounded-xl" />
          <Skeleton className="h-24 rounded-xl" />
        </div>
      ),
    },
    {
      name: "Single shimmer",
      description:
        "A shimmering skeleton around other skeletons passes one synchronized highlight over all of them.",
      layout: "padded",
      render: () => (
        <Skeleton className="grid w-full max-w-xl grid-cols-3 gap-4 rounded-xl bg-transparent">
          <Skeleton animation="none" className="h-24 rounded-xl" />
          <Skeleton animation="none" className="h-24 rounded-xl" />
          <Skeleton animation="none" className="h-24 rounded-xl" />
        </Skeleton>
      ),
    },
    {
      name: "Animation types",
      layout: "padded",
      render: () => (
        <div className="grid w-full max-w-xl grid-cols-1 gap-6 sm:grid-cols-3">
          {ANIMATIONS.map(([label, animation]) => (
            <div key={animation} className="space-y-2">
              <p className="truncate text-xs text-muted-foreground">{label}</p>
              <div className="space-y-3 rounded-lg p-4">
                <Skeleton animation={animation} className="h-20 rounded-lg" />
                <Skeleton
                  animation={animation}
                  className="h-3 w-3/5 rounded-lg"
                />
                <Skeleton
                  animation={animation}
                  className="h-3 w-4/5 rounded-lg"
                />
              </div>
            </div>
          ))}
        </div>
      ),
    },
  ],
};
