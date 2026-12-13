import { FileTextIcon } from "lucide-react";
import type { ReactNode } from "react";
import type { StoryFile } from "@/components/storyboard/types";
import {
  ChatSource,
  ChatSourceIcon,
  ChatSourceIconFallback,
  ChatSourcePreview,
  ChatSourcePreviewDescription,
  ChatSourcePreviewDomain,
  ChatSourcePreviewHeader,
  ChatSourcePreviewLink,
  ChatSourcePreviewTitle,
  ChatSources,
  ChatSourcesContent,
  ChatSourcesList,
  ChatSourcesMore,
  ChatSourcesTrigger,
  ChatSourceTitle,
  ChatSourceTrigger,
} from "@/components/ui/chat-source";

// Monochrome marks drawn with currentColor. Story data stays offline: no
// favicon services; sources without a mark get the first-letter badge.
function ReactMark() {
  return (
    <svg
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth="1.5"
      aria-hidden="true"
    >
      <circle cx="12" cy="12" r="2" fill="currentColor" stroke="none" />
      <ellipse cx="12" cy="12" rx="10" ry="4" />
      <ellipse cx="12" cy="12" rx="10" ry="4" transform="rotate(60 12 12)" />
      <ellipse cx="12" cy="12" rx="10" ry="4" transform="rotate(120 12 12)" />
    </svg>
  );
}

function TailwindMark() {
  return (
    <svg viewBox="0 0 24 24" fill="currentColor" aria-hidden="true">
      <path d="M12 6c-2.67 0-4.33 1.33-5 4 1-1.33 2.17-1.83 3.5-1.5.76.19 1.31.74 1.91 1.35.98 1 2.09 2.15 4.59 2.15 2.67 0 4.33-1.33 5-4-1 1.33-2.17 1.83-3.5 1.5-.76-.19-1.31-.74-1.91-1.35C15.61 7.15 14.5 6 12 6M7 12c-2.67 0-4.33 1.33-5 4 1-1.33 2.17-1.83 3.5-1.5.76.19 1.31.74 1.91 1.35C8.39 16.85 9.5 18 12 18c2.67 0 4.33-1.33 5-4-1 1.33-2.17 1.83-3.5 1.5-.76-.19-1.31-.74-1.91-1.35C10.61 13.15 9.5 12 7 12" />
    </svg>
  );
}

function VercelMark() {
  return (
    <svg viewBox="0 0 24 24" fill="currentColor" aria-hidden="true">
      <path d="M12 3 22 20H2z" />
    </svg>
  );
}

interface Source {
  href: string;
  domain: string;
  title: string;
  description: string;
  mark?: ReactNode;
}

const SOURCES: readonly Source[] = [
  {
    href: "https://heroui.com",
    domain: "heroui.com",
    title: "HeroUI",
    description: "Beautiful, fast, and modern React UI components.",
  },
  {
    href: "https://react.dev",
    domain: "react.dev",
    title: "React",
    description: "The library for web and native user interfaces.",
    mark: <ReactMark />,
  },
  {
    href: "https://tailwindcss.com",
    domain: "tailwindcss.com",
    title: "Tailwind CSS",
    description:
      "A utility-first CSS framework for rapidly building custom designs.",
    mark: <TailwindMark />,
  },
  {
    href: "https://developer.mozilla.org",
    domain: "developer.mozilla.org",
    title: "MDN",
    description: "Resources for developers, by developers.",
  },
  {
    href: "https://vercel.com/docs",
    domain: "vercel.com",
    title: "Vercel docs",
    description: "Deploy, preview, and ship frontend apps.",
    mark: <VercelMark />,
  },
];

// The source's mark, or its first letter.
function SourceLogo({ source }: { source: Source }) {
  return source.mark ? (
    <ChatSourceIcon>{source.mark}</ChatSourceIcon>
  ) : (
    <ChatSourceIconFallback>{source.title.charAt(0)}</ChatSourceIconFallback>
  );
}

// A link chip with the standard preview, composed as in Usage.
function SourceChip({ source }: { source: Source }) {
  return (
    <ChatSource>
      <ChatSourceTrigger href={source.href}>
        <SourceLogo source={source} />
        <ChatSourceTitle>{source.title}</ChatSourceTitle>
      </ChatSourceTrigger>
      <ChatSourcePreview>
        <ChatSourcePreviewLink href={source.href}>
          <ChatSourcePreviewHeader>
            <SourceLogo source={source} />
            <ChatSourcePreviewDomain>{source.domain}</ChatSourcePreviewDomain>
          </ChatSourcePreviewHeader>
          <ChatSourcePreviewTitle>{source.title}</ChatSourcePreviewTitle>
          <ChatSourcePreviewDescription>
            {source.description}
          </ChatSourcePreviewDescription>
        </ChatSourcePreviewLink>
      </ChatSourcePreview>
    </ChatSource>
  );
}

// A document chip: no `href`, so no link and no preview.
function DocumentChip({ name }: { name: string }) {
  return (
    <ChatSource>
      <ChatSourceTrigger>
        <ChatSourceIcon className="text-muted-foreground">
          <FileTextIcon />
        </ChatSourceIcon>
        <ChatSourceTitle>{name}</ChatSourceTitle>
      </ChatSourceTrigger>
    </ChatSource>
  );
}

function Usage() {
  return (
    <div className="flex flex-wrap items-center gap-2">
      <ChatSource>
        <ChatSourceTrigger href="https://heroui.com">
          <ChatSourceIconFallback>H</ChatSourceIconFallback>
          <ChatSourceTitle>HeroUI</ChatSourceTitle>
        </ChatSourceTrigger>
        <ChatSourcePreview>
          <ChatSourcePreviewLink href="https://heroui.com">
            <ChatSourcePreviewHeader>
              <ChatSourceIconFallback>H</ChatSourceIconFallback>
              <ChatSourcePreviewDomain>heroui.com</ChatSourcePreviewDomain>
            </ChatSourcePreviewHeader>
            <ChatSourcePreviewTitle>HeroUI</ChatSourcePreviewTitle>
            <ChatSourcePreviewDescription>
              Beautiful, fast, and modern React UI components.
            </ChatSourcePreviewDescription>
          </ChatSourcePreviewLink>
        </ChatSourcePreview>
      </ChatSource>
      <ChatSource>
        <ChatSourceTrigger>
          <ChatSourceIcon className="text-muted-foreground">
            <FileTextIcon />
          </ChatSourceIcon>
          <ChatSourceTitle>Q3-launch-brief.pdf</ChatSourceTitle>
        </ChatSourceTrigger>
      </ChatSource>
    </div>
  );
}

// Overlapping 20px logos ringed in the page color, like HeroUI's demo.
function StackedMarks({ sources }: { sources: readonly Source[] }) {
  return (
    <span className="inline-flex -space-x-1.5">
      {sources.map((source) => (
        <span
          key={source.href}
          className="inline-flex size-5 items-center justify-center rounded-full border border-background bg-surface text-[10px] font-medium text-foreground uppercase [&>svg]:size-3"
        >
          {source.mark ?? source.title.charAt(0)}
        </span>
      ))}
    </span>
  );
}

function Grouped() {
  const sources = SOURCES.slice(0, 3);
  return (
    <div className="w-full max-w-xl">
      <ChatSources>
        <ChatSourcesTrigger>
          <StackedMarks sources={sources} />
          {sources.length} sources
        </ChatSourcesTrigger>
        <ChatSourcesContent>
          <ChatSourcesList>
            {sources.map((source) => (
              <SourceChip key={source.href} source={source} />
            ))}
          </ChatSourcesList>
        </ChatSourcesContent>
      </ChatSources>
    </div>
  );
}

function MaxVisible() {
  return (
    <ChatSourcesList maxVisible={3}>
      {SOURCES.map((source) => (
        <SourceChip key={source.href} source={source} />
      ))}
      <ChatSourcesMore />
    </ChatSourcesList>
  );
}

// Your own chip label and preview markup inside the same parts.
function CustomPreview() {
  return (
    <ChatSource>
      <ChatSourceTrigger href="https://react.dev">
        <ChatSourceIcon>
          <ReactMark />
        </ChatSourceIcon>
        <ChatSourceTitle>React docs</ChatSourceTitle>
      </ChatSourceTrigger>
      <ChatSourcePreview>
        <div className="flex max-w-72 flex-col gap-2">
          <div className="flex items-center gap-2">
            <ChatSourceIcon>
              <ReactMark />
            </ChatSourceIcon>
            <span className="text-sm font-medium text-foreground">
              react.dev
            </span>
          </div>
          <p className="text-sm text-muted-foreground">
            Official React documentation for learning modern React patterns.
          </p>
        </div>
      </ChatSourcePreview>
    </ChatSource>
  );
}

function InAMessage() {
  const [heroui, react, tailwind] = SOURCES;
  return (
    <div className="flex max-w-xl flex-col gap-3 text-sm/6">
      <p>
        Server Components render on the server and send no JavaScript for
        themselves, so they suit data fetching and static markup{" "}
        {react && <SourceChip source={react} />}. Put{" "}
        <code className="font-mono text-[0.9em]">"use client"</code> on the
        smallest interactive leaf, and style it with utility classes{" "}
        {tailwind && <SourceChip source={tailwind} />}. Component libraries
        built on accessible primitives handle focus and keyboard support for you{" "}
        {heroui && <SourceChip source={heroui} />}.
      </p>
      <ChatSources>
        <ChatSourcesTrigger>
          <StackedMarks sources={SOURCES.slice(0, 3)} />
          {SOURCES.length} sources
        </ChatSourcesTrigger>
        <ChatSourcesContent>
          <ChatSourcesList maxVisible={3}>
            {SOURCES.map((source) => (
              <SourceChip key={source.href} source={source} />
            ))}
            <DocumentChip name="architecture-notes.md" />
            <ChatSourcesMore />
          </ChatSourcesList>
        </ChatSourcesContent>
      </ChatSources>
    </div>
  );
}

export const stories: StoryFile = {
  description:
    "Citation chips and grouped source lists for AI responses. Compose each chip from a trigger, an icon and a title, plus an optional hover preview.",
  stories: [
    {
      name: "Usage",
      description:
        "A link chip (`ChatSourceTrigger` with `href`) with a composed hover preview, and a document chip (no `href`). A source without a logo shows `ChatSourceIconFallback` with its first letter.",
      render: Usage,
    },
    {
      name: "Grouped",
      description:
        "`ChatSources` folds a `ChatSourcesList` behind stacked logos and a count.",
      layout: "padded",
      render: Grouped,
    },
    {
      name: "Max visible",
      description:
        '`maxVisible` on `ChatSourcesList` shows the first sources; a `ChatSourcesMore` child shows "+N more" and turns into "Show less".',
      render: MaxVisible,
    },
    {
      name: "Custom preview",
      description:
        "Your own chip label and preview markup inside `ChatSourcePreview`, instead of the preview parts.",
      render: CustomPreview,
    },
    {
      name: "In a message",
      description: "Inline citations in an answer, then the grouped sources.",
      layout: "padded",
      render: InAMessage,
    },
  ],
};
