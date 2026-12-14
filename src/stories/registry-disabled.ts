import type { StoryFile } from "@/components/storyboard/types";

/*
 * Stands in for `registry.ts` in production builds without
 * ENABLE_STORYBOARD (see `turbopack.resolveAlias` in next.config.ts). The
 * storyboard answers 404 there, but its pages would still send every
 * story's code (and fixtures, admin screens included) to whoever opened
 * them; with this, none of it is in the build.
 */
export const storyFiles: Record<string, StoryFile> = {};
