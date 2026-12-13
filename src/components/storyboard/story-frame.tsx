"use client";

import { cn } from "cn";
import { useState } from "react";
import { Button } from "@/components/ui/button";

const VIEWPORTS = [
  { label: "Mobile", width: 390 },
  { label: "Tablet", width: 820 },
  { label: "Desktop", width: null },
] as const;

type Viewport = (typeof VIEWPORTS)[number]["label"];

/**
 * Renders a full-page story in an iframe so its media queries respond to the
 * chosen viewport width rather than the storyboard window.
 */
export function StoryFrame({ src, title }: { src: string; title: string }) {
  const [viewport, setViewport] = useState<Viewport>("Desktop");
  const width = VIEWPORTS.find((v) => v.label === viewport)?.width ?? null;

  return (
    <div className="flex flex-col gap-3">
      <div role="toolbar" aria-label="Viewport" className="flex gap-1">
        {VIEWPORTS.map((v) => (
          <Button
            key={v.label}
            size="xs"
            variant={v.label === viewport ? "tertiary" : "ghost"}
            aria-pressed={v.label === viewport}
            onClick={() => setViewport(v.label)}
          >
            {v.label}
            {v.width ? (
              <span className="text-muted-foreground tabular-nums">
                {v.width}
              </span>
            ) : null}
          </Button>
        ))}
      </div>
      <div className="flex justify-center overflow-x-auto rounded-3xl bg-background-tertiary p-3">
        <iframe
          src={src}
          title={title}
          style={width ? { width } : undefined}
          className={cn(
            "h-[720px] max-w-full shrink-0 rounded-2xl bg-background shadow-surface",
            width ? null : "w-full",
          )}
        />
      </div>
    </div>
  );
}
