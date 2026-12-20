"use client";

import { cn } from "cn";
import { ArrowUpRightIcon } from "lucide-react";
import { useTranslations } from "next-intl";
import { useState } from "react";
import { ChatMessageAction } from "@/components/ui/chat-message-actions";
import {
  ChatSourceIcon,
  ChatSourceIconFallback,
} from "@/components/ui/chat-source";
import {
  Drawer,
  DrawerBody,
  DrawerContent,
  DrawerHeader,
  DrawerTitle,
} from "@/components/ui/drawer";
import {
  Sheet,
  SheetBody,
  SheetContent,
  SheetHeader,
  SheetTitle,
} from "@/components/ui/sheet";
import { useIsMobile } from "@/hooks/use-mobile";
import { faviconDomainOf } from "@/lib/ai/tools/web-urls";
import { initialOf, type MessageSource } from "./sources";

/*
 * What an answer's web tools found (`sources.ts`): an action in the
 * message's footer (three site icons and "N sources") that opens a panel
 * listing every page, a side sheet on desktop and a bottom drawer on phones
 * (like the run inspector). Pages the answer links to come first, under
 * "Cited"; the rest under "Also found".
 *
 * Links in the answer itself stay ordinary Markdown links: the model often
 * links a whole phrase, and anything shorter would cut it.
 *
 * Titles, sites and snippets come from the web: React escapes them, and
 * only http(s) URLs become links (`sourcesOf` checks).
 *
 * Site icons come from our own `/api/favicon` (the server asks Google's
 * favicon service, so the browser never talks to a third party). Until one
 * loads the badge is blank; a site without one shows its initial.
 */

type IconState = "loading" | "loaded" | "failed";

/**
 * The site's favicon, or its initial when it has none; a circle either
 * way (the backdrop keeps a transparent icon round, the hairline keeps a
 * pale one visible). The favicon is hidden until it has loaded, so a
 * broken image never shows.
 */
export function SiteIcon({
  source,
  className,
}: {
  source: MessageSource;
  className?: string;
}) {
  const domain = faviconDomainOf(source.domain);
  const [state, setState] = useState<IconState>(domain ? "loading" : "failed");
  if (!domain || state === "failed") {
    return (
      <ChatSourceIconFallback className={className}>
        {initialOf(source)}
      </ChatSourceIconFallback>
    );
  }
  return (
    <ChatSourceIcon
      data-state={state}
      className={cn(
        "relative overflow-hidden rounded-full bg-surface after:pointer-events-none after:absolute after:inset-0 after:rounded-[inherit] after:outline after:-outline-offset-1 after:outline-black/10 dark:after:outline-white/10",
        className,
      )}
    >
      {/* biome-ignore lint/performance/noImgElement: a 16px icon from our own route; next/image adds nothing here. */}
      <img
        src={`/api/favicon?domain=${encodeURIComponent(domain)}`}
        alt=""
        width={16}
        height={16}
        decoding="async"
        className="opacity-0 transition-opacity duration-150 ease-out in-data-[state=loaded]:opacity-100"
        onLoad={() => setState("loaded")}
        onError={() => setState("failed")}
        // An image that settled before hydration fires no event: read it.
        ref={(image) => {
          if (image?.complete) {
            setState(image.naturalWidth > 0 ? "loaded" : "failed");
          }
        }}
      />
    </ChatSourceIcon>
  );
}

function StackedIcons({ sources }: { sources: readonly MessageSource[] }) {
  return (
    <span aria-hidden="true" className="inline-flex -space-x-1">
      {sources.map((source) => (
        <span
          key={source.key}
          className="inline-flex rounded-full ring-2 ring-background"
        >
          <SiteIcon source={source} className="text-[10px] text-foreground" />
        </span>
      ))}
    </span>
  );
}

/** "The Hindu · thehindu.com", or the host alone when that is the name. */
function SiteLine({ source }: { source: MessageSource }) {
  const t = useTranslations("chat.sources");
  const host = source.domain.replace(/^www\./, "");
  const named = source.site !== host && source.site !== source.domain;
  return (
    <span className="flex min-w-0 items-center gap-1.5 text-xs text-muted-foreground">
      <span className="min-w-0 truncate">
        {named
          ? t.rich("siteAndHost", {
              site: source.site,
              host,
              name: (chunks) => (
                <span className="text-foreground/86">{chunks}</span>
              ),
            })
          : host}
      </span>
      <ArrowUpRightIcon
        aria-hidden="true"
        className="ms-auto size-3.5 shrink-0 opacity-0 transition-opacity duration-150 group-hover:opacity-100 group-focus-visible:opacity-100"
      />
    </span>
  );
}

function SourceRow({ source }: { source: MessageSource }) {
  return (
    <li>
      <a
        data-slot="source-row"
        href={source.url}
        target="_blank"
        rel="noopener noreferrer"
        className="group -mx-3 flex gap-3 rounded-xl p-3 no-underline outline-none transition-colors duration-150 hover:bg-default-hover focus-visible:focus-ring"
      >
        <SiteIcon source={source} className="mt-px size-5" />
        <span className="flex min-w-0 flex-1 flex-col gap-1">
          <SiteLine source={source} />
          <span className="line-clamp-2 text-sm font-medium text-pretty wrap-break-word text-foreground">
            {source.title}
          </span>
          {source.snippet ? (
            <span className="line-clamp-3 text-sm text-pretty wrap-break-word text-muted-foreground">
              {source.snippet}
            </span>
          ) : null}
        </span>
      </a>
    </li>
  );
}

function SourceGroup({
  title,
  sources,
}: {
  title?: string;
  sources: readonly MessageSource[];
}) {
  if (sources.length === 0) {
    return null;
  }
  return (
    <section className="flex flex-col gap-1">
      {title ? (
        <h3 className="text-xs font-medium text-muted-foreground">{title}</h3>
      ) : null}
      <ul className="flex flex-col">
        {sources.map((source) => (
          <SourceRow key={source.key} source={source} />
        ))}
      </ul>
    </section>
  );
}

function SourceList({ sources }: { sources: readonly MessageSource[] }) {
  const t = useTranslations("chat.sources");
  const cited = sources.filter((source) => source.cited);
  const others = sources.filter((source) => !source.cited);
  // Headings only when they tell the two kinds apart.
  if (cited.length === 0 || others.length === 0) {
    return <SourceGroup sources={sources} />;
  }
  return (
    <>
      <SourceGroup title={t("cited")} sources={cited} />
      <SourceGroup title={t("alsoFound")} sources={others} />
    </>
  );
}

function SourcesPanel({
  open,
  onOpenChange,
  sources,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  sources: readonly MessageSource[];
}) {
  const t = useTranslations("chat.sources");
  const isMobile = useIsMobile();
  if (isMobile) {
    return (
      <Drawer open={open} onOpenChange={onOpenChange} showSwipeHandle>
        <DrawerContent
          data-slot="message-sources-panel"
          className="[--drawer-height:85dvh]"
        >
          <DrawerHeader>
            <DrawerTitle className="text-base font-medium">
              {t("title")}
            </DrawerTitle>
          </DrawerHeader>
          <DrawerBody className="flex flex-col gap-4 pb-6">
            <SourceList sources={sources} />
          </DrawerBody>
        </DrawerContent>
      </Drawer>
    );
  }
  return (
    <Sheet open={open} onOpenChange={onOpenChange}>
      <SheetContent
        data-slot="message-sources-panel"
        side="right"
        className="w-md gap-4 px-0 pb-0"
      >
        <SheetHeader className="px-6 pe-14">
          <SheetTitle>{t("title")}</SheetTitle>
        </SheetHeader>
        <SheetBody className="mx-0 flex flex-col gap-4 px-6 pb-6 text-foreground">
          <SourceList sources={sources} />
        </SheetBody>
      </SheetContent>
    </Sheet>
  );
}

/**
 * The footer action: the first three sites' icons and the count. Opens the
 * panel with every source.
 */
export function MessageSourcesAction({
  sources,
}: {
  sources: readonly MessageSource[];
}) {
  const t = useTranslations("chat.sources");
  const [open, setOpen] = useState(false);
  if (sources.length === 0) {
    return null;
  }
  return (
    <>
      <ChatMessageAction
        data-slot="message-sources-trigger"
        tooltip={false}
        aria-haspopup="dialog"
        aria-expanded={open}
        onClick={() => setOpen(true)}
        className="w-auto! gap-1.5 px-2 text-xs font-normal tabular-nums"
      >
        <StackedIcons sources={sources.slice(0, 3)} />
        {t("count", { count: sources.length })}
      </ChatMessageAction>
      <SourcesPanel open={open} onOpenChange={setOpen} sources={sources} />
    </>
  );
}
