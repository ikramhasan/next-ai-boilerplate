import { ArrowUpIcon, MicIcon, PlusIcon } from "lucide-react";
import { type ReactNode, useState } from "react";
import type { StoryFile } from "@/components/storyboard/types";
import { Button } from "@/components/ui/button";
import {
  ModelSelector,
  ModelSelectorDetail,
  ModelSelectorDetailContext,
  ModelSelectorDetailDescription,
  ModelSelectorDetailHeader,
  ModelSelectorDetailIcon,
  ModelSelectorDetailName,
  ModelSelectorDetailRating,
  ModelSelectorDetailStats,
  ModelSelectorDetailTitle,
  ModelSelectorEffort,
  ModelSelectorEffortEnds,
  ModelSelectorEffortHeader,
  ModelSelectorEffortHint,
  ModelSelectorEffortLabel,
  type ModelSelectorEffortLevel,
  ModelSelectorEffortTrack,
  ModelSelectorEffortValue,
  ModelSelectorEmpty,
  ModelSelectorEmptyDescription,
  ModelSelectorEmptyTitle,
  ModelSelectorGroup,
  ModelSelectorGroupLabel,
  ModelSelectorItem,
  ModelSelectorItemBadge,
  ModelSelectorItemDetail,
  ModelSelectorItemIcon,
  ModelSelectorItemMeta,
  ModelSelectorItemName,
  ModelSelectorList,
  ModelSelectorPopover,
  ModelSelectorSearch,
  ModelSelectorTitle,
  ModelSelectorTrigger,
  ModelSelectorTriggerIcon,
  ModelSelectorTriggerName,
  ModelSelectorValue,
} from "@/components/ui/model-selector";

// Provider marks, 16px, as HeroUI's demos draw them.
function AnthropicMark() {
  return (
    <svg aria-hidden="true" viewBox="0 0 256 257" fill="#d97757">
      <path d="m50.228 170.321 50.357-28.257.843-2.463-.843-1.361h-2.462l-8.426-.518-28.775-.778-24.952-1.037-24.175-1.296-6.092-1.297L0 125.796l.583-3.759 5.12-3.434 7.324.648 16.202 1.101 24.304 1.685 17.629 1.037 26.118 2.722h4.148l.583-1.685-1.426-1.037-1.101-1.037-25.147-17.045-27.22-18.017-14.258-10.37-7.713-5.25-3.888-4.925-1.685-10.758 7-7.713 9.397.649 2.398.648 9.527 7.323 20.35 15.75L94.817 91.9l3.889 3.24 1.555-1.102.195-.777-1.75-2.917-14.453-26.118-15.425-26.572-6.87-11.018-1.814-6.61c-.648-2.723-1.102-4.991-1.102-7.778l7.972-10.823L71.42 0l10.63 1.426 4.472 3.888 6.61 15.101 10.694 23.786 16.591 32.34 4.861 9.592 2.592 8.879.973 2.722h1.685v-1.556l1.36-18.211 2.528-22.36 2.463-28.776.843-8.1 4.018-9.722 7.971-5.25 6.222 2.981 5.12 7.324-.713 4.73-3.046 19.768-5.962 30.98-3.889 20.739h2.268l2.593-2.593 10.499-13.934 17.628-22.036 7.778-8.749 9.073-9.657 5.833-4.601h11.018l8.1 12.055-3.628 12.443-11.342 14.388-9.398 12.184-13.48 18.147-8.426 14.518.778 1.166 2.01-.194 30.46-6.481 16.462-2.982 19.637-3.37 8.88 4.148.971 4.213-3.5 8.62-20.998 5.184-24.628 4.926-36.682 8.685-.454.324.519.648 16.526 1.555 7.065.389h17.304l32.21 2.398 8.426 5.574 5.055 6.805-.843 5.184-12.962 6.611-17.498-4.148-40.83-9.721-14-3.5h-1.944v1.167l11.666 11.406 21.387 19.314 26.767 24.887 1.36 6.157-3.434 4.86-3.63-.518-23.526-17.693-9.073-7.972-20.545-17.304h-1.36v1.814l4.73 6.935 25.017 37.59 1.296 11.536-1.814 3.76-6.481 2.268-7.13-1.297-14.647-20.544-15.1-23.138-12.185-20.739-1.49.843-7.194 77.448-3.37 3.953-7.778 2.981-6.48-4.925-3.436-7.972 3.435-15.749 4.148-20.544 3.37-16.333 3.046-20.285 1.815-6.74-.13-.454-1.49.194-15.295 20.999-23.267 31.433-18.406 19.702-4.407 1.75-7.648-3.954.713-7.064 4.277-6.286 25.47-32.405 15.36-20.092 9.917-11.6-.065-1.686h-.583L44.07 198.125l-12.055 1.555-5.185-4.86.648-7.972 2.463-2.593 20.35-13.999z" />
    </svg>
  );
}

function OpenAIMark() {
  return (
    <svg aria-hidden="true" viewBox="0 0 24 24" fill="currentColor">
      <path d="M22.282 9.821a5.985 5.985 0 0 0-.516-4.911 6.046 6.046 0 0 0-6.51-2.9A6.065 6.065 0 0 0 4.981 4.182a5.985 5.985 0 0 0-3.998 2.9 6.046 6.046 0 0 0 .743 7.096 5.98 5.98 0 0 0 .511 4.911 6.051 6.051 0 0 0 6.515 2.9A5.985 5.985 0 0 0 13.26 24a6.056 6.056 0 0 0 5.772-4.206 5.99 5.99 0 0 0 3.997-2.9 6.056 6.056 0 0 0-.747-7.073m-9.022 12.608a4.476 4.476 0 0 1-2.877-1.041l.142-.08 4.778-2.758a.795.795 0 0 0 .393-.682v-6.737l2.02 1.169a.07.07 0 0 1 .038.052v5.583a4.504 4.504 0 0 1-4.494 4.494M3.6 18.304a4.47 4.47 0 0 1-.535-3.014l.142.085 4.783 2.758a.77.77 0 0 0 .781 0l5.843-3.368v2.332a.08.08 0 0 1-.033.062L9.74 19.95a4.5 4.5 0 0 1-6.141-1.646M2.341 7.896a4.485 4.485 0 0 1 2.365-1.973V11.6a.766.766 0 0 0 .388.677l5.814 3.354-2.02 1.169a.08.08 0 0 1-.071 0l-4.83-2.787A4.504 4.504 0 0 1 2.34 7.872zm16.596 3.856-5.833-3.388L15.119 7.2a.08.08 0 0 1 .071 0l4.83 2.791a4.494 4.494 0 0 1-.676 8.104v-5.677a.79.79 0 0 0-.407-.667m2.011-3.023-.142-.085-4.773-2.782a.776.776 0 0 0-.786 0L9.409 9.23V6.897a.07.07 0 0 1 .028-.061l4.83-2.787a4.499 4.499 0 0 1 6.68 4.66zM8.307 12.863l-2.02-1.164a.08.08 0 0 1-.038-.056V6.074a4.499 4.499 0 0 1 7.376-3.453l-.142.08-4.778 2.758a.795.795 0 0 0-.393.682zm1.098-2.365 2.602-1.5 2.607 1.5v2.999l-2.598 1.5-2.607-1.5Z" />
    </svg>
  );
}

function GeminiMark() {
  return (
    <svg aria-hidden="true" viewBox="0 0 24 24" fill="#3186ff">
      <path d="M12 2c0 5.523 4.477 10 10 10-5.523 0-10 4.477-10 10 0-5.523-4.477-10-10-10 5.523 0 10-4.477 10-10Z" />
    </svg>
  );
}

function XAIMark() {
  return (
    <svg aria-hidden="true" viewBox="0 0 1024 1024" fill="currentColor">
      <path d="M395.479 633.828L735.91 381.105C752.599 368.715 776.454 373.548 784.406 392.792C826.26 494.285 807.561 616.253 724.288 699.996C641.016 783.739 525.151 802.104 419.247 760.277L303.556 814.143C469.49 928.202 670.987 899.995 796.901 773.282C896.776 672.843 927.708 535.937 898.785 412.476L899.047 412.739C857.105 231.37 909.358 158.874 1016.4 10.6326C1018.93 7.11771 1021.47 3.60279 1024 0L883.144 141.651V141.212L395.392 633.916" />
      <path d="M325.226 695.251C206.128 580.84 226.662 403.776 328.285 301.668C403.431 226.097 526.549 195.254 634.026 240.596L749.454 186.994C728.657 171.88 702.007 155.623 671.424 144.2C533.19 86.9942 367.693 115.465 255.323 228.382C147.234 337.081 113.244 504.215 171.613 646.833C215.216 753.423 143.739 828.818 71.7385 904.916C46.2237 931.893 20.6216 958.87 0 987.429L325.139 695.339" />
    </svg>
  );
}

function MoonshotMark() {
  return (
    <svg aria-hidden="true" viewBox="0 0 512 512" fillRule="evenodd">
      <path d="M503 114.333v280c0 60.711-49.29 110-110 110H113c-60.711 0-110-49.289-110-110v-280c0-60.71 49.289-110 110-110h280c60.71 0 110 49.29 110 110z" />
      <path
        fill="#027aff"
        d="M342.065 189.759c1.886-2.42 3.541-4.63 5.289-6.77.81-1.007.74-1.771-.046-2.824-7.58-9.965-8.298-21.028-3.935-32.254 3.275-8.448 10.52-12.406 19.373-13.25 5.52-.521 10.936.046 15.959 2.73 6.596 3.53 10.438 8.912 11.688 16.341.995 5.926.81 11.712-.868 17.452-2.974 10.161-10.277 15.427-20.287 16.758-8.31 1.11-16.734 1.25-25.113 1.817-.648.046-1.308 0-2.06 0z"
      />
      <path
        fill="#fff"
        d="M321.512 144.254h-50.064l-39.637 90.384h-56.036v-89.99H131v232.868h44.787v-98.103h78.973c13.598 0 26.015-7.927 31.744-20.252v118.355h44.787v-98.103c0-23.342-18.239-42.97-41.523-44.671v-.116h-24.593a45.577 45.577 0 0026.884-24.534l29.453-65.838z"
      />
    </svg>
  );
}

const LOW: ModelSelectorEffortLevel = { value: "low", label: "Low" };
const MEDIUM: ModelSelectorEffortLevel = { value: "medium", label: "Medium" };
const HIGH: ModelSelectorEffortLevel = { value: "high", label: "High" };
const MAX: ModelSelectorEffortLevel = {
  value: "max",
  label: "Max",
  description: "Max uses your usage limit faster.",
  tone: "max",
};
const ULTRA: ModelSelectorEffortLevel = {
  value: "ultra",
  label: "Ultra",
  description: "Ultra uses your limit fastest.",
  tone: "ultra",
};

// Story data. The selector takes no data: each story composes its parts from
// these records.
interface Model {
  id: string;
  name: string;
  /** Name in the trigger. */
  shortName?: string;
  provider: string;
  icon: ReactNode;
  badge?: string;
  description: string;
  intelligence: number;
  speed: number;
  contextWindow: string;
  efforts?: readonly ModelSelectorEffortLevel[];
  defaultEffort?: string;
}

const MODELS: Model[] = [
  {
    id: "claude-fable-5-2",
    name: "Claude Fable 5.2",
    shortName: "Fable 5.2",
    provider: "Anthropic",
    icon: <AnthropicMark />,
    badge: "New",
    description: "For demanding reasoning and long-horizon agentic work.",
    intelligence: 5,
    speed: 2,
    contextWindow: "1M",
    efforts: [LOW, MEDIUM, HIGH, MAX, ULTRA],
    defaultEffort: "high",
  },
  {
    id: "claude-opus-5-6",
    name: "Claude Opus 5.6",
    shortName: "Opus 5.6",
    provider: "Anthropic",
    icon: <AnthropicMark />,
    description: "Frontier intelligence for complex coding and agents.",
    intelligence: 5,
    speed: 3,
    contextWindow: "1M",
    efforts: [LOW, MEDIUM, HIGH, MAX, ULTRA],
    defaultEffort: "high",
  },
  {
    id: "claude-sonnet-5-6",
    name: "Claude Sonnet 5.6",
    shortName: "Sonnet 5.6",
    provider: "Anthropic",
    icon: <AnthropicMark />,
    description: "Balanced speed and intelligence for everyday work.",
    intelligence: 4,
    speed: 4,
    contextWindow: "1M",
    efforts: [LOW, MEDIUM, HIGH, MAX],
    defaultEffort: "medium",
  },
  {
    id: "claude-haiku-5-5",
    name: "Claude Haiku 5.5",
    shortName: "Haiku 5.5",
    provider: "Anthropic",
    icon: <AnthropicMark />,
    description: "The fastest model for quick answers.",
    intelligence: 3,
    speed: 5,
    contextWindow: "500K",
    efforts: [LOW, MEDIUM, HIGH],
    defaultEffort: "low",
  },
  {
    id: "gpt-6-1-sol",
    name: "GPT-6.1 Sol",
    provider: "OpenAI",
    icon: <OpenAIMark />,
    description: "Near-Astra performance for complex work at a lower cost.",
    intelligence: 4,
    speed: 3,
    contextWindow: "1.05M",
  },
];

const MORE_MODELS: Model[] = [
  ...MODELS,
  {
    id: "gemini-4-argon",
    name: "Gemini 4 Argon",
    provider: "Google",
    icon: <GeminiMark />,
    description: "Long-context reasoning across text, images and video.",
    intelligence: 5,
    speed: 3,
    contextWindow: "2M",
  },
  {
    id: "gemini-4-flash",
    name: "Gemini 4 Flash",
    provider: "Google",
    icon: <GeminiMark />,
    description: "Low latency for everyday chat.",
    intelligence: 3,
    speed: 5,
    contextWindow: "1M",
  },
  {
    id: "grok-4-7",
    name: "Grok 4.7",
    provider: "xAI",
    icon: <XAIMark />,
    description: "Real-time knowledge with a direct voice.",
    intelligence: 4,
    speed: 4,
    contextWindow: "256K",
  },
  {
    id: "kimi-k3-1-pro",
    name: "Kimi K3.1 Pro",
    provider: "Moonshot AI",
    icon: <MoonshotMark />,
    description: "Open weights tuned for agentic coding.",
    intelligence: 4,
    speed: 3,
    contextWindow: "256K",
  },
];

// Input / output price per 1M tokens.
const PRICES: Record<string, string> = {
  "claude-fable-5-2": "$12 / $60",
  "claude-opus-5-6": "$6 / $30",
  "claude-sonnet-5-6": "$2 / $10",
  "claude-haiku-5-5": "$0.50 / $2.50",
  "gpt-6-1-sol": "$3 / $18",
  "gemini-4-argon": "$4 / $20",
  "gemini-4-flash": "$0.30 / $1.20",
  "grok-4-7": "$3 / $15",
  "kimi-k3-1-pro": "$1 / $4",
};

/* -- Story-local helpers: the parts each story repeats ----------------------- */

// The selected model's logo and short name, inside the trigger.
function SelectedModel({ models }: { models: readonly Model[] }) {
  return (
    <ModelSelectorValue>
      {(value) => {
        const model = models.find((item) => item.id === value);
        return (
          <>
            {model && (
              <ModelSelectorTriggerIcon>{model.icon}</ModelSelectorTriggerIcon>
            )}
            <ModelSelectorTriggerName>
              {model ? (model.shortName ?? model.name) : "Model"}
            </ModelSelectorTriggerName>
          </>
        );
      }}
    </ModelSelectorValue>
  );
}

// One row: logo, name, chip, optional meta, and the detail card's content.
function ModelItem({ model, meta }: { model: Model; meta?: ReactNode }) {
  return (
    <ModelSelectorItem
      value={model.id}
      effortLevels={model.efforts}
      defaultEffort={model.defaultEffort}
    >
      <ModelSelectorItemIcon>{model.icon}</ModelSelectorItemIcon>
      <ModelSelectorItemName>{model.name}</ModelSelectorItemName>
      {model.badge && (
        <ModelSelectorItemBadge>{model.badge}</ModelSelectorItemBadge>
      )}
      {meta !== undefined && (
        <ModelSelectorItemMeta>{meta}</ModelSelectorItemMeta>
      )}
      <ModelSelectorItemDetail>
        <ModelSelectorDetailHeader>
          <ModelSelectorDetailTitle>
            <ModelSelectorDetailIcon>{model.icon}</ModelSelectorDetailIcon>
            <ModelSelectorDetailName>{model.name}</ModelSelectorDetailName>
          </ModelSelectorDetailTitle>
          <ModelSelectorDetailDescription>
            {model.description}
          </ModelSelectorDetailDescription>
        </ModelSelectorDetailHeader>
        <ModelSelectorDetailStats>
          <ModelSelectorDetailRating value={model.intelligence}>
            Intelligence
          </ModelSelectorDetailRating>
          <ModelSelectorDetailRating value={model.speed}>
            Speed
          </ModelSelectorDetailRating>
          <ModelSelectorDetailContext>
            <strong>{model.contextWindow}</strong> context window
          </ModelSelectorDetailContext>
        </ModelSelectorDetailStats>
      </ModelSelectorItemDetail>
    </ModelSelectorItem>
  );
}

// A group per provider, in the order the models are listed.
function ProviderGroups({
  models,
  meta,
}: {
  models: readonly Model[];
  meta?: (model: Model) => ReactNode;
}) {
  const providers = [...new Set(models.map((model) => model.provider))];
  return providers.map((provider) => (
    <ModelSelectorGroup key={provider}>
      <ModelSelectorGroupLabel>{provider}</ModelSelectorGroupLabel>
      {models
        .filter((model) => model.provider === provider)
        .map((model) => (
          <ModelItem key={model.id} model={model} meta={meta?.(model)} />
        ))}
    </ModelSelectorGroup>
  ));
}

// The effort slider for the selected model's levels.
function EffortControl() {
  return (
    <ModelSelectorEffort>
      <ModelSelectorEffortHeader>
        <ModelSelectorEffortLabel>Effort</ModelSelectorEffortLabel>
        <ModelSelectorEffortValue />
      </ModelSelectorEffortHeader>
      <ModelSelectorEffortTrack />
      <ModelSelectorEffortEnds>
        <span>Faster</span>
        <span>Smarter</span>
      </ModelSelectorEffortEnds>
      <ModelSelectorEffortHint />
    </ModelSelectorEffort>
  );
}

/* -- Stories ----------------------------------------------------------------- */

function Composer() {
  const [message, setMessage] = useState("");
  return (
    <div className="flex w-[min(640px,calc(100vw-4rem))] flex-col gap-2 rounded-2xl bg-surface p-3 shadow-surface">
      <textarea
        aria-label="Message input"
        placeholder="Ask anything"
        rows={2}
        value={message}
        onChange={(event) => setMessage(event.target.value)}
        className="resize-none bg-transparent px-1 text-base outline-none placeholder:text-muted-foreground sm:text-sm"
      />
      <div className="flex items-center gap-2">
        <Button variant="tertiary" size="icon" aria-label="Add files">
          <PlusIcon />
        </Button>
        <div className="ms-auto flex items-center gap-2">
          <ModelSelector defaultValue="claude-opus-5-6" defaultEffort="ultra">
            <ModelSelectorTrigger>
              <SelectedModel models={MODELS} />
            </ModelSelectorTrigger>
            <ModelSelectorPopover>
              <ModelSelectorTitle>Models</ModelSelectorTitle>
              <ModelSelectorList>
                <ProviderGroups models={MODELS} />
              </ModelSelectorList>
              <EffortControl />
              <ModelSelectorDetail />
            </ModelSelectorPopover>
          </ModelSelector>
          <Button variant="tertiary" size="icon" aria-label="Dictate">
            <MicIcon />
          </Button>
          <Button
            size="icon"
            aria-label="Send message"
            disabled={message.trim() === ""}
          >
            <ArrowUpIcon />
          </Button>
        </div>
      </div>
    </div>
  );
}

function EffortLevels() {
  return (
    <ModelSelector defaultValue="claude-sonnet-5-6" defaultEffort="max">
      <ModelSelectorTrigger>
        <SelectedModel models={MODELS} />
      </ModelSelectorTrigger>
      <ModelSelectorPopover>
        <ModelSelectorTitle>Models</ModelSelectorTitle>
        <ModelSelectorList>
          <ProviderGroups models={MODELS} />
        </ModelSelectorList>
        <EffortControl />
        <ModelSelectorDetail />
      </ModelSelectorPopover>
    </ModelSelector>
  );
}

function Composition() {
  return (
    <ModelSelector
      searchable
      defaultValue="claude-opus-5-6"
      defaultEffort="medium"
    >
      <ModelSelectorTrigger>
        <SelectedModel models={MORE_MODELS} />
      </ModelSelectorTrigger>
      <ModelSelectorPopover className="[--model-selector-popover-width:288px]">
        <ModelSelectorSearch />
        <ModelSelectorTitle>Models</ModelSelectorTitle>
        <ModelSelectorList>
          <ProviderGroups
            models={MORE_MODELS}
            meta={(model) => PRICES[model.id]}
          />
          <ModelSelectorEmpty>
            {(query) => (
              <>
                <ModelSelectorEmptyTitle>
                  No models match “{query}”
                </ModelSelectorEmptyTitle>
                <ModelSelectorEmptyDescription>
                  Try a model or provider name.
                </ModelSelectorEmptyDescription>
              </>
            )}
          </ModelSelectorEmpty>
        </ModelSelectorList>
        <p className="px-2 pt-1 pb-2 text-xs text-muted-foreground">
          Price per 1M tokens, input / output
        </p>
        <EffortControl />
        <ModelSelectorDetail />
      </ModelSelectorPopover>
    </ModelSelector>
  );
}

function Controlled() {
  const [model, setModel] = useState("claude-opus-5-6");
  const [effort, setEffort] = useState("high");
  const current = MODELS.find((item) => item.id === model);
  const level = current?.efforts?.find((item) => item.value === effort);
  return (
    <div className="flex flex-col items-center gap-4">
      <ModelSelector
        value={model}
        onValueChange={setModel}
        effort={effort}
        onEffortChange={setEffort}
      >
        <ModelSelectorTrigger>
          <SelectedModel models={MODELS} />
        </ModelSelectorTrigger>
        <ModelSelectorPopover>
          <ModelSelectorTitle>Models</ModelSelectorTitle>
          <ModelSelectorList>
            <ProviderGroups models={MODELS} />
          </ModelSelectorList>
          <EffortControl />
          <ModelSelectorDetail />
        </ModelSelectorPopover>
      </ModelSelector>
      <p className="text-sm text-muted-foreground">
        {current?.name}
        {level && ` · ${level.label}`}
      </p>
    </div>
  );
}

export const stories: StoryFile = {
  description:
    "A model picker for AI composers, with provider groups, search, model details, and per-model effort levels. Composed from parts: you write the trigger, groups, rows, detail card content and effort control.",
  stories: [
    {
      name: "Usage",
      description:
        "In a composer toolbar. Each `ModelSelectorItem` carries its row, its `ModelSelectorItemDetail` card content and its `effortLevels`. Hover a model for its details; Opus starts on Ultra.",
      render: Composer,
    },
    {
      name: "Effort levels",
      description:
        "Each item registers its own `effortLevels` and `defaultEffort`. Max and Ultra use more of the usage limit; a model without the current level falls back to its default, and switching back restores it.",
      render: EffortLevels,
    },
    {
      name: "Composition",
      description:
        "A `searchable` root with `ModelSelectorSearch` and `ModelSelectorEmpty`, prices in `ModelSelectorItemMeta`, a pricing note above the slider, and a wider popover.",
      render: Composition,
    },
    {
      name: "Controlled",
      description:
        "The model and the level are controlled with `value`/`onValueChange` and `effort`/`onEffortChange`.",
      render: Controlled,
    },
  ],
};
