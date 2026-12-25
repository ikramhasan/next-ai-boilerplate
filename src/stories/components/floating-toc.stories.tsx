import { type ComponentProps, useRef, useState } from "react";
import type { StoryFile } from "@/components/storyboard/types";
import { Button } from "@/components/ui/button";
import {
  FloatingToc,
  FloatingTocBar,
  FloatingTocContent,
  FloatingTocItem,
  FloatingTocLabel,
  FloatingTocTrigger,
} from "@/components/ui/floating-toc";
import { useActiveSection } from "@/hooks/use-active-section";

interface Section {
  id: string;
  title: string;
  level?: number;
}

const SECTIONS: readonly Section[] = [
  { id: "overview", title: "Overview" },
  { id: "installation", title: "Installation" },
  { id: "quick-start", title: "Quick start" },
  { id: "configuration", title: "Configuration" },
  { id: "api-reference", title: "API reference" },
  { id: "troubleshooting", title: "Troubleshooting" },
];

const NESTED_SECTIONS: readonly Section[] = [
  { id: "principles", title: "Design principles" },
  { id: "composability", title: "Composability", level: 2 },
  { id: "accessibility", title: "Accessibility first", level: 2 },
  { id: "getting-started", title: "Getting started" },
  { id: "install", title: "Installation", level: 2 },
  { id: "project-setup", title: "Project setup", level: 2 },
  { id: "core", title: "Core components" },
  { id: "layout", title: "Layout primitives", level: 2 },
  { id: "interactive", title: "Interactive elements", level: 2 },
  { id: "buttons", title: "Buttons & actions", level: 3 },
  { id: "forms", title: "Form controls", level: 3 },
  { id: "data-display", title: "Data display", level: 2 },
  { id: "tables", title: "Tables", level: 3 },
  { id: "charts", title: "Charts", level: 3 },
  { id: "theming", title: "Theming" },
  { id: "color-tokens", title: "Color tokens", level: 2 },
  { id: "dark-mode", title: "Dark mode", level: 2 },
  { id: "advanced", title: "Advanced patterns" },
  { id: "changelog", title: "Changelog" },
];

const ARTICLE: readonly (Section & { body: string })[] = [
  {
    id: "introduction",
    title: "Introduction",
    body: "Welcome to the documentation. This guide covers everything you need to get started with the library, from installation to advanced usage patterns.",
  },
  {
    id: "getting-started",
    title: "Getting started",
    body: "Install the package using your preferred package manager. The library supports npm, yarn, and pnpm out of the box with zero configuration needed.",
  },
  {
    id: "api-reference",
    title: "API reference",
    body: "The API provides a clean interface for building composable components. Each component follows the compound pattern, giving you full control over rendering.",
  },
  {
    id: "examples",
    title: "Examples",
    body: "Browse through real-world examples to see how the components work in production scenarios. Each example is fully functional and can be copied directly.",
  },
  {
    id: "faq",
    title: "FAQ",
    body: "Find answers to the most commonly asked questions about the library, including migration guides, browser support, and accessibility compliance.",
  },
];

// Section ids per story: several stories render on one storyboard page.
function articleIds(prefix: string) {
  return ARTICLE.map((section) => `${prefix}-${section.id}`);
}

const ARTICLE_IDS = {
  hover: articleIds("hover"),
  press: articleIds("press"),
  page: articleIds("page"),
};

function scrollToSection(id: string) {
  document.getElementById(id)?.scrollIntoView({
    behavior: window.matchMedia("(prefers-reduced-motion: reduce)").matches
      ? "auto"
      : "smooth",
    block: "start",
  });
}

// A TOC whose active entry follows clicks, for the standalone demos.
function TocDemo({
  sections = SECTIONS,
  label,
  ...props
}: Omit<ComponentProps<typeof FloatingToc>, "children"> & {
  sections?: readonly Section[];
  label?: string;
}) {
  const [active, setActive] = useState(sections[0]?.id);
  return (
    <FloatingToc {...props}>
      <FloatingTocTrigger aria-label="Table of contents">
        {sections.map((section) => (
          <FloatingTocBar
            key={section.id}
            active={section.id === active}
            level={section.level}
          />
        ))}
      </FloatingTocTrigger>
      <FloatingTocContent>
        {label && <FloatingTocLabel>{label}</FloatingTocLabel>}
        {sections.map((section) => (
          <FloatingTocItem
            key={section.id}
            active={section.id === active}
            level={section.level}
            onClick={() => setActive(section.id)}
          >
            {section.title}
          </FloatingTocItem>
        ))}
      </FloatingTocContent>
    </FloatingToc>
  );
}

function ArticleToc({
  ids,
  active,
  ...props
}: Omit<ComponentProps<typeof FloatingToc>, "children"> & {
  ids: readonly string[];
  active: string | undefined;
}) {
  return (
    <FloatingToc {...props}>
      <FloatingTocTrigger aria-label="Table of contents">
        {ids.map((id) => (
          <FloatingTocBar key={id} active={id === active} />
        ))}
      </FloatingTocTrigger>
      <FloatingTocContent>
        {ARTICLE.map((section, index) => {
          const id = ids[index] ?? section.id;
          return (
            <FloatingTocItem
              key={id}
              active={id === active}
              onClick={() => scrollToSection(id)}
            >
              {section.title}
            </FloatingTocItem>
          );
        })}
      </FloatingTocContent>
    </FloatingToc>
  );
}

// The TOC pinned to the side of a scrolling article, tracking the section in
// view and scrolling to a section on click.
function InPage({
  triggerMode = "hover",
}: {
  triggerMode?: "hover" | "press";
}) {
  const ids = ARTICLE_IDS[triggerMode];
  const scrollRef = useRef<HTMLDivElement>(null);
  const active = useActiveSection(ids, { root: scrollRef });
  return (
    <div className="relative h-105 w-full max-w-160 overflow-hidden rounded-xl border bg-background">
      <div
        ref={scrollRef}
        // biome-ignore lint/a11y/noNoninteractiveTabindex: the arrow keys scroll it.
        tabIndex={0}
        className="h-full overflow-y-auto p-8 pe-16 scrollbar-thin"
      >
        {ARTICLE.map((section, index) => (
          <section
            key={section.id}
            id={ids[index]}
            className="min-h-48 scroll-mt-4"
          >
            <h2
              data-active={ids[index] === active || undefined}
              className="text-base font-semibold transition-colors data-[active]:text-primary"
            >
              {section.title}
            </h2>
            <p className="mt-2 text-sm/6 text-muted-foreground">
              {section.body}
            </p>
          </section>
        ))}
      </div>
      <div className="absolute top-1/2 right-3 -translate-y-1/2">
        <ArticleToc ids={ids} active={active} triggerMode={triggerMode} />
      </div>
    </div>
  );
}

function Controlled() {
  const [open, setOpen] = useState(false);
  return (
    <div className="flex items-center gap-10">
      <Button variant="secondary" onClick={() => setOpen((value) => !value)}>
        {open ? "Close" : "Open"} table of contents
      </Button>
      <TocDemo open={open} onOpenChange={setOpen} />
    </div>
  );
}

// A long article in the window scroll, with the TOC fixed to the viewport.
function DocsPage() {
  const ids = ARTICLE_IDS.page;
  const active = useActiveSection(ids, { offset: 96 });
  return (
    <div className="min-h-dvh bg-background">
      <article className="mx-auto max-w-2xl px-6 py-16">
        <p className="text-sm font-medium text-primary">Documentation</p>
        <h1 className="mt-2 text-3xl font-semibold tracking-tight">
          Building with the component library
        </h1>
        {ARTICLE.map((section, index) => (
          <section
            key={section.id}
            id={ids[index]}
            className="mt-16 min-h-[70vh] scroll-mt-24"
          >
            <h2 className="text-xl font-semibold">{section.title}</h2>
            {[0, 1, 2].map((paragraph) => (
              <p
                key={paragraph}
                className="mt-4 text-base/7 text-muted-foreground"
              >
                {section.body}
              </p>
            ))}
          </section>
        ))}
      </article>
      <div className="fixed top-1/2 right-4 -translate-y-1/2">
        <ArticleToc ids={ids} active={active} />
      </div>
    </div>
  );
}

export const stories: StoryFile = {
  description:
    "A floating table of contents: bars mark each section and open a list of them on hover or press.",
  stories: [
    {
      name: "Usage",
      render: () => <TocDemo />,
    },
    {
      name: "In page",
      description:
        "Tracks the section in view with `useActiveSection` and scrolls to a section on click.",
      layout: "padded",
      render: () => <InPage />,
    },
    {
      name: "Hierarchical",
      description: "Deeper levels draw shorter bars and indent their items.",
      render: () => <TocDemo sections={NESTED_SECTIONS} label="Contents" />,
    },
    {
      name: "Left placement",
      description: "Bars align to the left and the panel opens to the right.",
      render: () => <TocDemo placement="left" />,
    },
    {
      name: "Press mode",
      description: "Opens on press instead of hover.",
      render: () => <TocDemo triggerMode="press" />,
    },
    {
      name: "Press mode in page",
      layout: "padded",
      render: () => <InPage triggerMode="press" />,
    },
    {
      name: "Custom delays",
      description: "Opens instantly and stays open for a second after leaving.",
      render: () => <TocDemo openDelay={0} closeDelay={1000} />,
    },
    {
      name: "Controlled",
      render: () => <Controlled />,
    },
    {
      name: "Docs page",
      description: "Fixed to the viewport, tracking the window scroll.",
      layout: "fullscreen",
      render: () => <DocsPage />,
    },
  ],
};
