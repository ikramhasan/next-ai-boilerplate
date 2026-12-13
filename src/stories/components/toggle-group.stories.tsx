import {
  AlignCenterIcon,
  AlignLeftIcon,
  AlignRightIcon,
  BoldIcon,
  ItalicIcon,
  StrikethroughIcon,
  UnderlineIcon,
} from "lucide-react";
import { type ComponentProps, type ReactNode, useState } from "react";
import type { StoryFile } from "@/components/storyboard/types";
import {
  ToggleGroup,
  ToggleGroupItem,
  ToggleGroupSeparator,
} from "@/components/ui/toggle-group";

type ToggleGroupProps = ComponentProps<typeof ToggleGroup>;

const FORMATS = [
  ["bold", "Bold", BoldIcon],
  ["italic", "Italic", ItalicIcon],
  ["underline", "Underline", UnderlineIcon],
  ["strikethrough", "Strikethrough", StrikethroughIcon],
] as const;

const ALIGNMENTS = [
  ["left", "Left", AlignLeftIcon],
  ["center", "Center", AlignCenterIcon],
  ["right", "Right", AlignRightIcon],
] as const;

function FormatGroup({
  count = 4,
  separators = true,
  disabledItem,
  ...props
}: Omit<ToggleGroupProps, "children"> & {
  count?: number;
  separators?: boolean;
  disabledItem?: string;
}) {
  const vertical = props.orientation === "vertical";

  return (
    <ToggleGroup multiple size="icon" {...props}>
      {FORMATS.slice(0, count).map(([value, label, Icon], index) => (
        <ToggleGroupItem
          key={value}
          value={value}
          aria-label={label}
          disabled={value === disabledItem}
        >
          {separators && index > 0 && (
            <ToggleGroupSeparator
              orientation={vertical ? "horizontal" : "vertical"}
            />
          )}
          <Icon />
        </ToggleGroupItem>
      ))}
    </ToggleGroup>
  );
}

function AlignGroup(props: Omit<ToggleGroupProps, "children">) {
  return (
    <ToggleGroup {...props}>
      {ALIGNMENTS.map(([value, label, Icon], index) => (
        <ToggleGroupItem key={value} value={value}>
          {index > 0 && <ToggleGroupSeparator />}
          <Icon />
          {label}
        </ToggleGroupItem>
      ))}
    </ToggleGroup>
  );
}

function Labeled({ label, children }: { label: string; children: ReactNode }) {
  return (
    <div className="flex flex-col gap-2">
      <span className="text-sm text-muted-foreground">{label}</span>
      {children}
    </div>
  );
}

function ControlledGroup() {
  const [value, setValue] = useState<string[]>(["bold"]);

  return (
    <div className="flex flex-col gap-4">
      <FormatGroup value={value} onValueChange={setValue} />
      <p className="text-sm text-muted-foreground">
        Selected:{" "}
        <span className="font-medium">
          {value.length > 0 ? value.join(", ") : "None"}
        </span>
      </p>
    </div>
  );
}

export const stories: StoryFile = {
  description: "A set of toggle buttons joined into one control.",
  stories: [
    {
      name: "Usage",
      render: () => <FormatGroup />,
    },
    {
      name: "Sizes",
      render: () => (
        <div className="flex flex-col gap-6">
          <Labeled label="Small">
            <FormatGroup size="icon-sm" />
          </Labeled>
          <Labeled label="Medium (default)">
            <FormatGroup />
          </Labeled>
          <Labeled label="Large">
            <FormatGroup size="icon-lg" />
          </Labeled>
        </div>
      ),
    },
    {
      name: "Orientation",
      render: () => (
        <div className="flex items-start gap-8">
          <Labeled label="Horizontal">
            <FormatGroup count={3} />
          </Labeled>
          <Labeled label="Vertical">
            <FormatGroup count={3} orientation="vertical" />
          </Labeled>
        </div>
      ),
    },
    {
      name: "Full width",
      layout: "padded",
      render: () => (
        <div className="w-full max-w-md space-y-3">
          <FormatGroup className="w-full *:flex-1" />
          <AlignGroup className="w-full *:flex-1" />
        </div>
      ),
    },
    {
      name: "Disabled",
      render: () => (
        <div className="flex flex-col gap-6">
          <Labeled label="All buttons disabled">
            <FormatGroup count={3} disabled />
          </Labeled>
          <Labeled label="Individual button disabled">
            <FormatGroup count={3} disabledItem="italic" />
          </Labeled>
        </div>
      ),
    },
    {
      name: "Without separator",
      render: () => <FormatGroup separators={false} />,
    },
    {
      name: "Detached",
      render: () => (
        <div className="flex flex-col gap-6">
          <Labeled label="Attached (default)">
            <FormatGroup />
          </Labeled>
          <Labeled label="Detached">
            <FormatGroup spacing={1} />
          </Labeled>
        </div>
      ),
    },
    {
      name: "Selection mode",
      render: () => (
        <div className="flex flex-col gap-6">
          <Labeled label="Single selection">
            <AlignGroup defaultValue={["center"]} />
          </Labeled>
          <Labeled label="Multiple selection">
            <FormatGroup defaultValue={["bold", "underline"]} />
          </Labeled>
        </div>
      ),
    },
    {
      name: "Variants",
      render: () => (
        <div className="flex flex-col gap-6">
          <Labeled label="Default">
            <FormatGroup defaultValue={["bold"]} />
          </Labeled>
          <Labeled label="Ghost">
            <FormatGroup variant="ghost" defaultValue={["bold"]} />
          </Labeled>
          <Labeled label="Outline">
            <FormatGroup variant="outline" defaultValue={["bold"]} />
          </Labeled>
        </div>
      ),
    },
    {
      name: "Controlled",
      render: ControlledGroup,
    },
  ],
};
