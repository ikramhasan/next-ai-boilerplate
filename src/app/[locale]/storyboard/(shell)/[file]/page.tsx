import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { Suspense } from "react";
import { StoryFileView } from "@/components/storyboard/story-renderer";
import { findManifestEntry, storyManifest } from "@/stories/manifest";

type Params = PageProps<"/[locale]/storyboard/[file]">["params"];

export function generateStaticParams() {
  return storyManifest.map((entry) => ({ file: entry.slug }));
}

export async function generateMetadata({
  params,
}: PageProps<"/[locale]/storyboard/[file]">): Promise<Metadata> {
  const entry = findManifestEntry((await params).file);
  return { title: entry ? `${entry.title} · Storyboard` : "Storyboard" };
}

async function StoryFileContent({ params }: { params: Params }) {
  const { file } = await params;
  if (!findManifestEntry(file)) {
    notFound();
  }
  return <StoryFileView slug={file} />;
}

export default function StoryFilePage({
  params,
}: PageProps<"/[locale]/storyboard/[file]">) {
  return (
    <Suspense>
      <StoryFileContent params={params} />
    </Suspense>
  );
}
