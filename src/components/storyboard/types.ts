import type { ComponentType } from "react";

/**
 * How a story is framed:
 * - `centered`: content centered on a surface panel (default; single components).
 * - `padded`: content flows top-to-bottom on a surface panel (forms, lists).
 * - `fullscreen`: no panel; rendered in an iframe at a chosen viewport width so
 *   media queries behave like a real page (full app screens).
 */
export type StoryLayout = "centered" | "padded" | "fullscreen";

interface Story {
  name: string;
  description?: string;
  /** Overrides the file's layout for this story. */
  layout?: StoryLayout;
  render: ComponentType;
}

/**
 * What every `*.stories.tsx` file exports as `stories`. Its title and sidebar
 * group live in `src/stories/manifest.ts`.
 */
export interface StoryFile {
  description?: string;
  layout?: StoryLayout;
  stories: readonly Story[];
}

/** URL segment for a story name: "Icon only" → "icon-only". */
export function storySlug(name: string) {
  return name
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-|-$/g, "");
}
