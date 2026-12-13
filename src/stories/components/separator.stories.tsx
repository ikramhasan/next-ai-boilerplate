import { BellIcon, CompassIcon, SparklesIcon } from "lucide-react";
import { Fragment } from "react";
import type { StoryFile } from "@/components/storyboard/types";
import { Separator } from "@/components/ui/separator";

function Links() {
  return (
    <div className="flex h-5 items-center space-x-4 text-sm">
      <div>Blog</div>
      <Separator orientation="vertical" />
      <div>Docs</div>
      <Separator orientation="vertical" />
      <div>Source</div>
    </div>
  );
}

const SURFACES = [
  ["Default Surface", "bg-surface", "default"],
  ["Secondary Surface", "bg-surface-secondary", "secondary"],
  ["Tertiary Surface", "bg-surface-tertiary", "tertiary"],
  ["Transparent Surface", "border bg-transparent", "default"],
] as const;

const ITEMS = [
  ["Set Up Notifications", "Receive account activity updates", BellIcon],
  [
    "Set up Browser Extension",
    "Connect your browser to your account",
    CompassIcon,
  ],
  ["Mint Collectible", "Create your first collectible", SparklesIcon],
] as const;

export const stories: StoryFile = {
  description: "Visually separates content.",
  stories: [
    {
      name: "Usage",
      render: () => (
        <div className="max-w-md">
          <div className="space-y-1">
            <h4 className="font-medium">HeroUI v3 Components</h4>
            <p className="text-sm text-muted-foreground">
              Beautiful, fast and modern React UI library.
            </p>
          </div>
          <Separator className="my-4" />
          <Links />
        </div>
      ),
    },
    {
      name: "Variants",
      render: () => (
        <div className="flex w-36 flex-col items-center gap-3">
          <div>Default Variant</div>
          <Separator variant="default" />
          <div>Secondary Variant</div>
          <Separator variant="secondary" />
          <div>Tertiary Variant</div>
          <Separator variant="tertiary" />
        </div>
      ),
    },
    {
      name: "With surface",
      render: () => (
        <div className="flex flex-col gap-8">
          {SURFACES.map(([title, surface, variant]) => (
            <div
              key={title}
              className={`flex min-w-[320px] flex-col gap-3 rounded-3xl p-6 ${surface}`}
            >
              <h3 className="text-base font-semibold text-foreground">
                {title}
              </h3>
              <Separator variant={variant} />
              <p className="text-sm text-muted-foreground">Surface Content</p>
            </div>
          ))}
        </div>
      ),
    },
    {
      name: "Vertical",
      render: Links,
    },
    {
      name: "With content",
      render: () => (
        <div className="w-md space-y-4">
          {ITEMS.map(([title, subtitle, Icon], index) => (
            <Fragment key={title}>
              <div className="flex items-center gap-3">
                <div className="flex size-12 items-center justify-center rounded-xl bg-default">
                  <Icon className="size-5" />
                </div>
                <div className="flex-1">
                  <h4 className="text-sm font-medium">{title}</h4>
                  <p className="text-sm text-muted-foreground">{subtitle}</p>
                </div>
              </div>
              {index < ITEMS.length - 1 && <Separator className="my-4" />}
            </Fragment>
          ))}
        </div>
      ),
    },
  ],
};
