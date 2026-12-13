import { cn } from "cn";
import type { StoryLayout } from "@/components/storyboard/types";

/** The surface a component story renders on, matching the HeroUI docs preview. */
export function StoryPanel({
  layout,
  children,
}: {
  layout: Exclude<StoryLayout, "fullscreen">;
  children: React.ReactNode;
}) {
  return (
    <div
      className={cn(
        "rounded-3xl bg-surface shadow-surface",
        layout === "centered"
          ? "flex min-h-48 flex-wrap items-center justify-center gap-3 p-10"
          : "flex flex-col gap-4 p-6",
      )}
    >
      {children}
    </div>
  );
}
