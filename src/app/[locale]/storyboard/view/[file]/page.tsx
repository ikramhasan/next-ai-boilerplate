import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { Suspense } from "react";
import { StoryView } from "@/components/storyboard/story-renderer";
import { findManifestEntry, storyManifest } from "@/stories/manifest";

type Params = PageProps<"/[locale]/storyboard/view/[file]">["params"];

export function generateStaticParams() {
  return storyManifest.map((entry) => ({ file: entry.slug }));
}

export async function generateMetadata({
  params,
}: PageProps<"/[locale]/storyboard/view/[file]">): Promise<Metadata> {
  const entry = findManifestEntry((await params).file);
  return { title: entry ? `${entry.title} · Storyboard` : "Storyboard" };
}

async function StoryContent({ params }: { params: Params }) {
  const { file } = await params;
  if (!findManifestEntry(file)) {
    notFound();
  }
  return <StoryView slug={file} />;
}

/** One story (`?story=<slug>`) with no storyboard chrome. */
export default function StoryViewPage({
  params,
}: PageProps<"/[locale]/storyboard/view/[file]">) {
  return (
    <Suspense>
      <StoryContent params={params} />
    </Suspense>
  );
}
