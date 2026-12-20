"use client";

import { cn } from "cn";
import {
  ArrowRightIcon,
  ArrowUpRightIcon,
  MegaphoneIcon,
  TriangleAlertIcon,
  XIcon,
} from "lucide-react";
import { useTranslations } from "next-intl";
import { Button } from "@/components/ui/button";
import { type AppHref, Link } from "@/i18n/navigation";
import {
  type AnnouncementTone,
  isInternalLink,
} from "@/lib/announcements/types";

/*
 * One announcement as a chip: an icon whose colour is the tone, the line (a
 * link when it has one: a path opens in the app, an address in a new tab),
 * and a close button when it can be dismissed. A pill while it fits on one
 * line, a rounded card when it wraps. The admin's preview shows it without
 * the button. Stored text is shown as written.
 */

const TONE: Record<
  AnnouncementTone,
  { icon: typeof MegaphoneIcon; className: string }
> = {
  info: { icon: MegaphoneIcon, className: "text-primary" },
  warning: { icon: TriangleAlertIcon, className: "text-warning" },
};

const LINK_CLASS =
  "group/link rounded-sm underline-offset-2 outline-none hover:underline focus-visible:focus-ring";

function Line({ text, linkUrl }: { text: string; linkUrl: string | null }) {
  if (!linkUrl) {
    return <span>{text}</span>;
  }
  if (isInternalLink(linkUrl)) {
    return (
      // Shown on every page: no prefetching wherever the path leads.
      <Link href={linkUrl as AppHref} prefetch={false} className={LINK_CLASS}>
        {text}
        <ArrowRightIcon
          aria-hidden
          className="ms-1 inline size-3.5 align-[-0.15em] transition-transform duration-150 ease-out group-hover/link:translate-x-0.5 motion-reduce:transition-none rtl:-scale-x-100"
        />
      </Link>
    );
  }
  return (
    <a
      href={linkUrl}
      target="_blank"
      rel="noopener noreferrer"
      className={LINK_CLASS}
    >
      {text}
      <ArrowUpRightIcon
        aria-hidden
        className="ms-1 inline size-3.5 align-[-0.15em] transition-transform duration-150 ease-out group-hover/link:-translate-y-px group-hover/link:translate-x-px motion-reduce:transition-none"
      />
    </a>
  );
}

export function AnnouncementBar({
  text,
  linkUrl,
  tone,
  onDismiss,
  className,
}: {
  text: string;
  linkUrl: string | null;
  tone: AnnouncementTone;
  /** Without it there is no close button (the admin's preview). */
  onDismiss?: () => void;
  className?: string;
}) {
  const t = useTranslations("shell.announcement");
  const { icon: Icon, className: toneClass } = TONE[tone];
  return (
    <section
      aria-label={t("label")}
      data-slot="announcement"
      data-tone={tone}
      className={cn(
        // Radius at half the one-line height: a pill, a card once it wraps.
        "flex w-fit max-w-full items-start gap-2 rounded-[1.25rem] border border-border bg-overlay py-1 ps-3 pe-1 text-overlay-foreground text-sm shadow-surface",
        className,
      )}
    >
      <Icon aria-hidden className={cn("mt-2 size-4 shrink-0", toneClass)} />
      <p className="min-w-0 flex-1 py-1.5 font-medium text-pretty [overflow-wrap:anywhere]">
        <Line text={text} linkUrl={linkUrl} />
      </p>
      {onDismiss ? (
        <Button
          variant="ghost"
          size="icon-sm"
          aria-label={t("dismiss")}
          onClick={onDismiss}
          className="shrink-0 rounded-full text-muted-foreground hover:text-foreground"
        >
          <XIcon />
        </Button>
      ) : (
        <span aria-hidden className="w-2 shrink-0" />
      )}
    </section>
  );
}
