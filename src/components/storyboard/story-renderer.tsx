"use client";

import { useSearchParams } from "next/navigation";
import { StoryFrame } from "@/components/storyboard/story-frame";
import { StoryPanel } from "@/components/storyboard/story-panel";
import { storySlug } from "@/components/storyboard/types";
import { Link } from "@/i18n/navigation";
import { findManifestEntry } from "@/stories/manifest";
import { storyFiles } from "@/stories/registry";

function findStoryFile(slug: string) {
  const entry = findManifestEntry(slug);
  return entry ? { entry, file: storyFiles[entry.slug] } : undefined;
}

/**
 * Stories are client components, so story files can use hooks. They are still
 * server-rendered like any client component (which also checks that the
 * components are SSR-safe), so touch browser-only APIs (`window`, `URL`,
 * `AudioContext`, …) only in effects or event handlers. Server pages pass in a
 * slug they've validated against the manifest.
 */
export function StoryFileView({ slug }: { slug: string }) {
  const found = findStoryFile(slug);
  if (!found) {
    return null;
  }
  const { entry, file } = found;

  return (
    <div className="mx-auto flex w-full max-w-5xl flex-col gap-10 px-6 py-10">
      <header className="flex flex-col gap-2">
        <p className="text-muted-foreground text-sm">{entry.group}</p>
        <h1 className="font-semibold text-3xl tracking-tight">{entry.title}</h1>
        {file.description ? (
          <p className="text-muted-foreground">{file.description}</p>
        ) : null}
      </header>
      {file.stories.length === 0 ? (
        <p className="text-muted-foreground">No stories yet.</p>
      ) : null}
      {file.stories.map((story) => {
        const id = storySlug(story.name);
        const href = `/storyboard/view/${slug}?story=${id}` as const;
        const layout = story.layout ?? file.layout ?? "centered";
        const Render = story.render;
        return (
          <section key={id} id={id} className="flex scroll-mt-6 flex-col gap-3">
            <div className="flex items-baseline justify-between gap-4">
              <div className="flex flex-col gap-1">
                <h2 className="font-semibold text-lg">{story.name}</h2>
                {story.description ? (
                  <p className="text-muted-foreground text-sm">
                    {story.description}
                  </p>
                ) : null}
              </div>
              <Link
                href={href}
                className="shrink-0 text-muted-foreground text-sm underline-offset-4 hover:text-foreground hover:underline"
              >
                Open alone
              </Link>
            </div>
            {layout === "fullscreen" ? (
              <StoryFrame src={href} title={`${entry.title}: ${story.name}`} />
            ) : (
              <StoryPanel layout={layout}>
                <Render />
              </StoryPanel>
            )}
          </section>
        );
      })}
    </div>
  );
}

/**
 * A single story, picked by `?story=<slug>`, with no storyboard chrome: for
 * iframes and screenshots. Must render inside a Suspense boundary.
 */
export function StoryView({ slug }: { slug: string }) {
  const name = useSearchParams().get("story");
  const file = findStoryFile(slug)?.file;
  const story = file?.stories.find((s) => storySlug(s.name) === name);
  if (!(file && story)) {
    return (
      <p className="p-10 text-muted-foreground">
        Story not found. Pick one from the storyboard.
      </p>
    );
  }
  const layout = story.layout ?? file.layout ?? "centered";
  const Render = story.render;

  if (layout === "fullscreen") {
    return <Render />;
  }
  return (
    <div
      className={
        layout === "centered"
          ? "flex min-h-dvh flex-wrap items-center justify-center gap-3 p-10"
          : "mx-auto flex w-full max-w-3xl flex-col gap-4 p-10"
      }
    >
      <Render />
    </div>
  );
}
