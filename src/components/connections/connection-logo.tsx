"use client";

import { cn } from "cn";
import { useState } from "react";

/*
 * An app's logo in a fixed tile, so nothing moves while it loads or when it
 * fails. Logos come only from the provider's logo host (the library drops
 * any other URL; the CSP's `img-src` allows only that host) and are drawn
 * on a white tile in both themes: most are made for a light background and
 * a black mark would vanish on a dark one. No logo, or one that fails to
 * load, shows the app's initials instead.
 */

const SIZES = {
  xs: { box: "size-6 rounded-md p-0.5", text: "text-[0.625rem]" },
  sm: { box: "size-8 rounded-lg p-1", text: "text-xs" },
  md: { box: "size-12 rounded-xl p-2", text: "text-sm" },
  lg: { box: "size-16 rounded-2xl p-2.5", text: "text-lg" },
} as const;

const segmenter =
  typeof Intl !== "undefined" && "Segmenter" in Intl
    ? new Intl.Segmenter(undefined, { granularity: "grapheme" })
    : null;

/** The first character as the eye sees it (an emoji, a CJK character). */
function firstGrapheme(word: string): string {
  if (segmenter) {
    for (const { segment } of segmenter.segment(word)) {
      return segment;
    }
    return "";
  }
  return Array.from(word)[0] ?? "";
}

function initialsOf(name: string): string {
  const words = name
    .replace(/[^\p{L}\p{N}\p{Extended_Pictographic}\s]/gu, " ")
    .trim()
    .split(/\s+/)
    .filter(Boolean);
  const initials = words.slice(0, 2).map(firstGrapheme).join("");
  return initials.toLocaleUpperCase() || "?";
}

export function ConnectionLogo({
  name,
  logoUrl,
  size = "md",
  className,
}: {
  name: string;
  logoUrl: string | null;
  size?: keyof typeof SIZES;
  className?: string;
}) {
  const [failedUrl, setFailedUrl] = useState<string | null>(null);
  const failed = logoUrl === null || failedUrl === logoUrl;
  const tile = SIZES[size];
  return (
    <span
      aria-hidden
      data-slot="connection-logo"
      className={cn(
        "relative flex shrink-0 items-center justify-center overflow-hidden outline-1 -outline-offset-1 outline-black/10 select-none dark:outline-white/10",
        tile.box,
        failed ? "bg-default font-semibold text-muted-foreground" : "bg-white",
        className,
      )}
    >
      {failed ? (
        <span className={cn("truncate leading-none", tile.text)}>
          {initialsOf(name)}
        </span>
      ) : (
        // biome-ignore lint/performance/noImgElement: SVG logos from one allowed host; next/image would only proxy them (see next.config.ts).
        <img
          src={logoUrl}
          alt=""
          width={48}
          height={48}
          // Not lazy: a deferred image reads as `complete` with no pixels,
          // which the ref below would take for a failure. Logos are tiny.
          decoding="async"
          referrerPolicy="no-referrer"
          draggable={false}
          className="size-full object-contain"
          // An image that failed before hydration never fires onError.
          ref={(image) => {
            if (image?.complete && image.naturalWidth === 0) {
              setFailedUrl(logoUrl);
            }
          }}
          onError={() => setFailedUrl(logoUrl)}
        />
      )}
    </span>
  );
}
