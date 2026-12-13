import type { StoryFile } from "@/components/storyboard/types";
import {
  Loader,
  LoaderIndicator,
  LoaderLabel,
  type LoaderVariant,
} from "@/components/ui/loader";
import { TextShimmer } from "@/components/ui/text-shimmer";

const VARIANTS: readonly { variant: LoaderVariant; status: string }[] = [
  { variant: "ring", status: "Loading" },
  { variant: "classic", status: "Fetching" },
  { variant: "dots", status: "Preparing" },
  { variant: "pulse", status: "Connecting" },
  { variant: "scan", status: "Reading a file" },
  { variant: "grid", status: "Working through steps" },
  { variant: "shuffle", status: "Organizing" },
  { variant: "wave", status: "Listening" },
  { variant: "sparkle", status: "Thinking" },
  { variant: "atom", status: "Reasoning" },
  { variant: "morph", status: "Shaping a plan" },
  { variant: "helix", status: "Planning" },
  { variant: "twist", status: "Solving" },
  { variant: "infinity", status: "Open-ended thinking" },
];

const LABELS: readonly { variant: LoaderVariant; label: string }[] = [
  { variant: "classic", label: "Fetching results" },
  { variant: "scan", label: "Reading report.pdf" },
  { variant: "grid", label: "Running 3 of 5 steps" },
  { variant: "shuffle", label: "Organizing your notes" },
  { variant: "wave", label: "Listening" },
  { variant: "sparkle", label: "Brainstorming ideas" },
  { variant: "atom", label: "Reasoning through options" },
  { variant: "morph", label: "Drafting a plan" },
  { variant: "helix", label: "Planning next steps" },
  { variant: "twist", label: "Solving the equation" },
];

export const stories: StoryFile = {
  description:
    "Animated indicators for general loading and AI work, like reading a file or reasoning.",
  stories: [
    {
      name: "Usage",
      description: "Every variant at the large size.",
      render: () => (
        <div className="grid grid-cols-3 gap-6 sm:grid-cols-7">
          {VARIANTS.map(({ variant, status }) => (
            <div key={variant} className="flex flex-col items-center gap-2">
              <Loader variant={variant} size="lg" aria-label={status} />
              <code className="font-mono text-xs text-muted-foreground">
                {variant}
              </code>
            </div>
          ))}
        </div>
      ),
    },
    {
      name: "With label",
      description:
        "Pass `label` to show text beside the indicator; screen readers read it instead of “Loading”.",
      render: () => (
        <div className="flex flex-col gap-3">
          {LABELS.map(({ variant, label }) => (
            <Loader key={variant} variant={variant} size="sm" label={label} />
          ))}
        </div>
      ),
    },
    {
      name: "Sizes",
      description:
        "sm (16px), md (20px), and lg (24px). Use sm next to a small Spinner and lg next to a medium one.",
      render: () => (
        <div className="flex items-end gap-8">
          {(["sm", "md", "lg"] as const).map((size) => (
            <div key={size} className="flex flex-col items-center gap-2">
              <Loader variant="grid" size={size} />
              <code className="font-mono text-xs text-muted-foreground">
                {size}
              </code>
            </div>
          ))}
        </div>
      ),
    },
    {
      name: "Colors",
      description: "The Spinner's colors; `current` inherits the text color.",
      render: () => (
        <div className="flex flex-col gap-3">
          <Loader variant="ring" color="accent" label="Generating" />
          <Loader variant="pulse" color="success" label="Saved" />
          <Loader
            variant="dots"
            color="warning"
            label="Rate limited, retrying"
          />
          <Loader variant="classic" color="danger" label="Reconnecting" />
          <span className="text-foreground">
            <Loader variant="wave" color="current" label="Transcribing audio" />
          </span>
        </div>
      ),
    },
    {
      name: "Composition",
      description:
        "LoaderIndicator and LoaderLabel take custom content, such as a TextShimmer label.",
      render: () => (
        <Loader variant="infinity" size="sm">
          <LoaderIndicator />
          <LoaderLabel>
            <TextShimmer>Thinking</TextShimmer>
          </LoaderLabel>
        </Loader>
      ),
    },
  ],
};
