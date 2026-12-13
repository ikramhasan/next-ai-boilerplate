import { cn } from "cn";
import {
  AppleIcon,
  ChevronDownIcon,
  ChevronUpIcon,
  QrCodeIcon,
  SmartphoneIcon,
} from "lucide-react";
import { useState } from "react";
import type { StoryFile } from "@/components/storyboard/types";
import { Button } from "@/components/ui/button";
import {
  Collapsible,
  CollapsibleContent,
  CollapsibleIndicator,
  CollapsibleTrigger,
} from "@/components/ui/collapsible";

const QR_CELLS = Array.from({ length: 49 }, (_, i) => ({
  id: `cell-${i}`,
  filled: (i * 7 + (i % 5) * 3) % 3 === 0,
}));

function QrPlaceholder() {
  return (
    <div
      aria-hidden="true"
      className="grid aspect-square w-full max-w-54 grid-cols-7 gap-1 rounded-2xl bg-surface p-4 shadow-surface"
    >
      {QR_CELLS.map((cell) => (
        <span
          key={cell.id}
          className={cn("rounded-xs", cell.filled && "bg-foreground")}
        />
      ))}
    </div>
  );
}

function BasicDisclosure() {
  const [open, setOpen] = useState(true);
  return (
    <div className="w-full max-w-md text-center">
      <Collapsible open={open} onOpenChange={setOpen}>
        <CollapsibleTrigger render={<Button variant="secondary" />}>
          <QrCodeIcon />
          Preview HeroUI Native
          <CollapsibleIndicator />
        </CollapsibleTrigger>
        <CollapsibleContent>
          <div className="mt-2 flex flex-col items-center gap-2 rounded-3xl bg-surface p-4 text-center shadow-surface">
            <p className="text-sm text-muted-foreground">
              Scan this QR code with your camera app to preview the HeroUI
              native components.
            </p>
            <QrPlaceholder />
            <p className="text-sm text-muted-foreground">
              Expo must be installed on your device.
            </p>
            <Button className="mt-4">
              <AppleIcon />
              Download on App Store
            </Button>
          </div>
        </CollapsibleContent>
      </Collapsible>
    </div>
  );
}

const GROUP = [
  {
    id: "preview",
    icon: <QrCodeIcon />,
    title: "Preview HeroUI Native",
    text: "Scan this QR code with your camera app to preview the HeroUI native components.",
    note: "Expo must be installed on your device.",
    action: "Preview on Expo Go",
  },
  {
    id: "download",
    icon: <SmartphoneIcon />,
    title: "Download App",
    text: "Download the HeroUI native app to explore our mobile components directly on your device.",
    note: "Available on iOS and Android devices.",
    action: "Download on App Store",
  },
];

// HeroUI DisclosureGroup: one panel open at a time, driven by shared state.
function DisclosureGroup({ withControls }: { withControls?: boolean }) {
  const [expanded, setExpanded] = useState<string | null>("preview");
  const index = GROUP.findIndex((item) => item.id === expanded);
  return (
    <div className="w-full max-w-md">
      <div className="flex w-full flex-col gap-4 p-4 [contain:layout_style]">
        {withControls ? (
          <div className="mb-2 flex items-center justify-between">
            <h3 className="text-lg font-semibold">HeroUI Native</h3>
            <div className="flex gap-2">
              <Button
                aria-label="Previous disclosure"
                disabled={index <= 0}
                size="icon-sm"
                variant="secondary"
                onClick={() => setExpanded(GROUP[index - 1]?.id ?? null)}
              >
                <ChevronUpIcon />
              </Button>
              <Button
                aria-label="Next disclosure"
                disabled={index >= GROUP.length - 1}
                size="icon-sm"
                variant="secondary"
                onClick={() => setExpanded(GROUP[index + 1]?.id ?? null)}
              >
                <ChevronDownIcon />
              </Button>
            </div>
          </div>
        ) : null}
        <div className="flex flex-col">
          {GROUP.map((item, i) => {
            const open = expanded === item.id;
            return (
              <div key={item.id}>
                {i > 0 ? <hr className="my-2 border-separator" /> : null}
                <Collapsible
                  open={open}
                  onOpenChange={(next) => setExpanded(next ? item.id : null)}
                >
                  <CollapsibleTrigger
                    render={
                      <Button
                        variant={open ? "secondary" : "tertiary"}
                        className={cn(
                          "w-full border-none",
                          !open && "bg-transparent",
                        )}
                      />
                    }
                  >
                    <span className="flex w-full items-center justify-start gap-2">
                      {item.icon}
                      {item.title}
                    </span>
                    <CollapsibleIndicator className="text-muted-foreground" />
                  </CollapsibleTrigger>
                  <CollapsibleContent>
                    <div className="mx-2 flex flex-col items-center gap-2 p-4 text-center">
                      <p className="text-sm text-muted-foreground">
                        {item.text}
                      </p>
                      <QrPlaceholder />
                      <p className="text-sm text-muted-foreground">
                        {item.note}
                      </p>
                      <Button className="mt-4">{item.action}</Button>
                    </div>
                  </CollapsibleContent>
                </Collapsible>
              </div>
            );
          })}
        </div>
      </div>
    </div>
  );
}

export const stories: StoryFile = {
  description:
    "HeroUI Disclosure: a trigger that shows and hides a single section of content.",
  stories: [
    {
      name: "Basic",
      render: BasicDisclosure,
    },
    {
      name: "Plain trigger",
      render: () => (
        <Collapsible className="w-full max-w-md">
          <CollapsibleTrigger className="flex w-full items-center gap-2 rounded-lg text-sm font-medium">
            What is HeroUI?
            <CollapsibleIndicator className="text-muted-foreground" />
          </CollapsibleTrigger>
          <CollapsibleContent>
            <p className="p-2 text-sm text-muted-foreground">
              HeroUI is a React component library built on top of Tailwind CSS
              and React Aria.
            </p>
          </CollapsibleContent>
        </Collapsible>
      ),
    },
    {
      name: "Disclosure group",
      description: "Only one disclosure is open at a time.",
      render: () => <DisclosureGroup />,
    },
    {
      name: "Disclosure group controlled",
      render: () => <DisclosureGroup withControls />,
    },
    {
      name: "Disabled",
      render: () => (
        <Collapsible disabled>
          <CollapsibleTrigger render={<Button variant="secondary" />}>
            Disabled disclosure
            <CollapsibleIndicator />
          </CollapsibleTrigger>
          <CollapsibleContent>
            <p className="p-2 text-sm">Hidden content.</p>
          </CollapsibleContent>
        </Collapsible>
      ),
    },
  ],
};
