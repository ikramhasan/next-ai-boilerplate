"use client";

import { cn } from "cn";
import { useLocale, useTranslations } from "next-intl";
import { type ComponentProps, useSyncExternalStore } from "react";
import { intlLocale, type Locale } from "@/i18n/config";
import { timeAgo } from "@/lib/chat-ui/time-ago";

// Message time: how long ago a message was sent, "5 minutes ago", in its
// action row. 12px muted text, 32px tall like the row's icon buttons so it
// sits on their baseline and dims with them; the full date is its title.
//
// The server words it by its own clock, so nothing moves when the page
// hydrates; the reader's clock and time zone take over right after (`key`: a
// new element, since React does not correct text that hydrated differently).
// One timer serves every message on the page, and a message renders
// again only when its own words change.
//
//   <MessageTime sentAt={1_766_000_000_000} />

const TICK_MS = 20_000;

const listeners = new Set<() => void>();
let timer: ReturnType<typeof setInterval> | undefined;
let now = 0;

function tick() {
  now = Date.now();
  for (const listener of listeners) {
    listener();
  }
}

function subscribe(listener: () => void) {
  if (listeners.size === 0) {
    now = Date.now();
    timer = setInterval(tick, TICK_MS);
  }
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
    if (listeners.size === 0) {
      clearInterval(timer);
    }
  };
}

/** The shared clock; the real one while nothing keeps it running. */
function clock(): number {
  return listeners.size === 0 ? Date.now() : now;
}

const never = () => () => undefined;

/** False on the server and while its HTML hydrates. */
function useHydrated(): boolean {
  return useSyncExternalStore(
    never,
    () => true,
    () => false,
  );
}

const formats = new Map<Locale, Intl.DateTimeFormat>();

function fullDate(sentAt: number, locale: Locale): string {
  let format = formats.get(locale);
  if (!format) {
    format = new Intl.DateTimeFormat(intlLocale(locale), {
      dateStyle: "medium",
      timeStyle: "short",
    });
    formats.set(locale, format);
  }
  return format.format(sentAt);
}

function MessageTime({
  sentAt,
  className,
  ...props
}: Omit<ComponentProps<"time">, "children" | "dateTime" | "title"> & {
  /** When the message was sent, in milliseconds since 1970. */
  sentAt: number;
}) {
  const locale = useLocale();
  const t = useTranslations("ui.messageTime");
  const hydrated = useHydrated();
  const words = () => {
    const { unit, count } = timeAgo(sentAt, clock());
    return t(unit, { count });
  };
  const label = useSyncExternalStore(subscribe, words, words);
  return (
    <time
      key={hydrated ? "reader" : "server"}
      suppressHydrationWarning
      data-slot="message-time"
      dateTime={new Date(sentAt).toISOString()}
      title={hydrated ? fullDate(sentAt, locale) : undefined}
      className={cn(
        "inline-flex h-8 shrink-0 items-center px-2 text-xs font-normal whitespace-nowrap text-muted-foreground tabular-nums",
        className,
      )}
      {...props}
    >
      {label}
    </time>
  );
}

export { MessageTime };
