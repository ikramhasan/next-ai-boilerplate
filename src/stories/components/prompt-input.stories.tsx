import {
  ArrowUpRightIcon,
  AsteriskIcon,
  ChevronDownIcon,
  CopyIcon,
  DatabaseIcon,
  EllipsisIcon,
  FileTextIcon,
  GitBranchIcon,
  ImageIcon,
  LayoutTemplateIcon,
  MicIcon,
  MonitorIcon,
  MusicIcon,
  PaperclipIcon,
  PencilIcon,
  PlusIcon,
  SparklesIcon,
  Trash2Icon,
  TypeIcon,
  XIcon,
} from "lucide-react";
import { type ReactNode, useEffect, useRef, useState } from "react";
import type { StoryFile } from "@/components/storyboard/types";
import {
  Attachment,
  AttachmentAction,
  AttachmentActions,
  AttachmentContent,
  AttachmentDescription,
  AttachmentMedia,
  AttachmentTitle,
} from "@/components/ui/attachment";
import { Avatar, AvatarFallback } from "@/components/ui/avatar";
import { Button } from "@/components/ui/button";
import {
  Command,
  CommandEmpty,
  CommandGroup,
  CommandInput,
  CommandItem,
  CommandList,
  CommandSeparator,
} from "@/components/ui/command";
import {
  DropdownMenu,
  DropdownMenuCheckboxItem,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuRadioGroup,
  DropdownMenuRadioItem,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import {
  ModelSelector,
  ModelSelectorGroup,
  ModelSelectorGroupLabel,
  ModelSelectorItem,
  ModelSelectorItemIcon,
  ModelSelectorItemName,
  ModelSelectorList,
  ModelSelectorPopover,
  ModelSelectorTitle,
  ModelSelectorTrigger,
  ModelSelectorTriggerIcon,
  ModelSelectorTriggerName,
  ModelSelectorValue,
} from "@/components/ui/model-selector";
import {
  Popover,
  PopoverContent,
  PopoverTrigger,
} from "@/components/ui/popover";
import {
  PromptInput,
  PromptInputAction,
  PromptInputAttach,
  PromptInputAttachments,
  PromptInputContent,
  PromptInputFooter,
  PromptInputQueue,
  PromptInputQueueItem,
  PromptInputQueueItemActions,
  PromptInputQueueItemBody,
  PromptInputQueueItemContent,
  PromptInputQueueItemHandle,
  PromptInputQueueItemIcon,
  PromptInputQueueItemMore,
  PromptInputQueueItemRemove,
  PromptInputQueueList,
  PromptInputSend,
  PromptInputShell,
  type PromptInputStatus,
  PromptInputTextarea,
  PromptInputTokenInput,
  PromptInputTokenSuggestion,
  PromptInputTokenSuggestions,
  type PromptInputTokenValue,
  PromptInputToolbar,
  PromptInputToolbarEnd,
  PromptInputToolbarStart,
  usePromptInput,
  usePromptInputTokens,
} from "@/components/ui/prompt-input";
import {
  PromptSuggestion,
  PromptSuggestionItem,
  PromptSuggestionItems,
} from "@/components/ui/prompt-suggestion";
import { TextShimmer } from "@/components/ui/text-shimmer";

const DISCLAIMER = "AI can make mistakes. Check important info.";

// HeroUI's demos sit on the page background, where the white field reads.
function Stage({
  children,
  className = "items-center",
}: {
  children: ReactNode;
  className?: string;
}) {
  return (
    <div
      className={`flex min-h-72 w-full flex-col justify-center rounded-2xl bg-background p-6 sm:p-10 ${className}`}
    >
      {children}
    </div>
  );
}

/* -- Run simulation -------------------------------------------------------- */

function clearTimers(timers: readonly number[]) {
  for (const timer of timers) {
    window.clearTimeout(timer);
  }
}

// submitted (0.4s) → streaming (1.4s) → ready, like HeroUI's run-state demo.
function useRun() {
  const [status, setStatus] = useState<PromptInputStatus>("ready");
  const timers = useRef<number[]>([]);

  const clear = () => {
    clearTimers(timers.current);
    timers.current = [];
  };

  useEffect(() => () => clearTimers(timers.current), []);

  return {
    status,
    start: () => {
      clear();
      setStatus("submitted");
      timers.current.push(
        window.setTimeout(() => setStatus("streaming"), 400),
        window.setTimeout(() => setStatus("ready"), 1800),
      );
    },
    stop: () => {
      clear();
      setStatus("ready");
    },
  };
}

/* -- Model picker ------------------------------------------------------------- */

const MODELS = [
  {
    id: "claude-opus-5-6",
    name: "Claude Opus 5.6",
    shortName: "Opus 5.6",
    provider: "Anthropic",
    icon: <AsteriskIcon className="text-warning" />,
  },
  {
    id: "claude-sonnet-5-6",
    name: "Claude Sonnet 5.6",
    shortName: "Sonnet 5.6",
    provider: "Anthropic",
    icon: <AsteriskIcon className="text-warning" />,
  },
  {
    id: "claude-haiku-5-5",
    name: "Claude Haiku 5.5",
    shortName: "Haiku 5.5",
    provider: "Anthropic",
    icon: <AsteriskIcon className="text-warning" />,
  },
  {
    id: "gpt-6-1",
    name: "GPT-6.1",
    provider: "OpenAI",
    icon: <SparklesIcon />,
  },
];

const PROVIDERS = [...new Set(MODELS.map((model) => model.provider))];

function ComposerModelPicker() {
  return (
    <ModelSelector defaultValue="claude-opus-5-6">
      <ModelSelectorTrigger>
        <ModelSelectorValue>
          {(value) => {
            const model = MODELS.find((item) => item.id === value);
            return (
              <>
                <ModelSelectorTriggerIcon>
                  {model?.icon}
                </ModelSelectorTriggerIcon>
                <ModelSelectorTriggerName>
                  {model?.shortName ?? model?.name}
                </ModelSelectorTriggerName>
              </>
            );
          }}
        </ModelSelectorValue>
      </ModelSelectorTrigger>
      <ModelSelectorPopover>
        <ModelSelectorTitle>Models</ModelSelectorTitle>
        <ModelSelectorList>
          {PROVIDERS.map((provider) => (
            <ModelSelectorGroup key={provider}>
              <ModelSelectorGroupLabel>{provider}</ModelSelectorGroupLabel>
              {MODELS.filter((model) => model.provider === provider).map(
                (model) => (
                  <ModelSelectorItem key={model.id} value={model.id}>
                    <ModelSelectorItemIcon>{model.icon}</ModelSelectorItemIcon>
                    <ModelSelectorItemName>{model.name}</ModelSelectorItemName>
                  </ModelSelectorItem>
                ),
              )}
            </ModelSelectorGroup>
          ))}
        </ModelSelectorList>
      </ModelSelectorPopover>
    </ModelSelector>
  );
}

/* -- Attachments ------------------------------------------------------------ */

interface DraftFile {
  id: string;
  name: string;
  size: number;
  image: boolean;
  state: "uploading" | "done";
}

function formatSize(bytes: number) {
  if (bytes < 1024) {
    return `${bytes} B`;
  }
  if (bytes < 1024 * 1024) {
    return `${Math.round(bytes / 1024)} KB`;
  }
  return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
}

// Added files "upload" for a moment, then settle.
function useDraftFiles() {
  const [files, setFiles] = useState<DraftFile[]>([]);
  const timers = useRef<number[]>([]);

  useEffect(() => () => clearTimers(timers.current), []);

  return {
    files,
    add: (added: File[]) => {
      const next = added.map((file) => ({
        id: `${file.name}-${file.lastModified}-${Math.random().toString(36).slice(2)}`,
        name: file.name,
        size: file.size,
        image: file.type.startsWith("image/"),
        state: "uploading" as const,
      }));
      setFiles((current) => [...current, ...next]);
      timers.current.push(
        window.setTimeout(() => {
          setFiles((current) =>
            current.map((file) =>
              next.some((item) => item.id === file.id)
                ? { ...file, state: "done" }
                : file,
            ),
          );
        }, 1200),
      );
    },
    remove: (id: string) =>
      setFiles((current) => current.filter((file) => file.id !== id)),
    clear: () => setFiles([]),
  };
}

function DraftAttachments({
  files,
  onRemove,
}: {
  files: readonly DraftFile[];
  onRemove: (id: string) => void;
}) {
  return (
    <PromptInputAttachments>
      {files.map((file) => (
        <Attachment key={file.id} size="sm" state={file.state}>
          <AttachmentMedia tone={file.image ? "primary" : "danger"}>
            {file.image ? <ImageIcon /> : <FileTextIcon />}
          </AttachmentMedia>
          <AttachmentContent>
            <AttachmentTitle>{file.name}</AttachmentTitle>
            <AttachmentDescription>
              {file.state === "uploading"
                ? "Uploading…"
                : formatSize(file.size)}
            </AttachmentDescription>
          </AttachmentContent>
          <AttachmentActions>
            <AttachmentAction
              aria-label={`Remove ${file.name}`}
              onClick={() => onRemove(file.id)}
            >
              <XIcon />
            </AttachmentAction>
          </AttachmentActions>
        </Attachment>
      ))}
    </PromptInputAttachments>
  );
}

/* -- Stories ----------------------------------------------------------------- */

function Composer({
  layout = "stacked",
  variant = "primary",
  placeholder,
  footer = DISCLAIMER,
  showModel = true,
}: {
  layout?: "stacked" | "compact" | "inline";
  variant?: "primary" | "secondary";
  placeholder?: string;
  footer?: string;
  showModel?: boolean;
}) {
  const [value, setValue] = useState("");
  const run = useRun();
  const files = useDraftFiles();
  return (
    <PromptInput
      layout={layout}
      variant={variant}
      value={value}
      onValueChange={setValue}
      status={run.status}
      onSubmit={() => {
        setValue("");
        files.clear();
        run.start();
      }}
      onStop={run.stop}
      onFilesAdded={files.add}
    >
      <PromptInputShell>
        <PromptInputContent>
          {files.files.length > 0 ? (
            <DraftAttachments files={files.files} onRemove={files.remove} />
          ) : null}
          <PromptInputTextarea placeholder={placeholder} />
        </PromptInputContent>
        <PromptInputToolbar>
          <PromptInputToolbarStart>
            <PromptInputAttach
              tooltip="Attach file"
              variant={variant === "secondary" ? "outline" : "tertiary"}
            />
          </PromptInputToolbarStart>
          <PromptInputToolbarEnd>
            {showModel && layout === "stacked" ? <ComposerModelPicker /> : null}
            <PromptInputSend />
          </PromptInputToolbarEnd>
        </PromptInputToolbar>
      </PromptInputShell>
      <PromptInputFooter>{footer}</PromptInputFooter>
    </PromptInput>
  );
}

function Usage() {
  return (
    <Stage>
      <div className="w-full max-w-160">
        <Composer />
      </div>
    </Stage>
  );
}

function Compact() {
  return (
    <Stage>
      <div className="w-full max-w-160">
        <Composer layout="compact" placeholder="Send follow-up" />
      </div>
    </Stage>
  );
}

function Inline() {
  return (
    <Stage>
      <div className="w-full max-w-160">
        <Composer layout="inline" placeholder="Send follow-up" />
      </div>
    </Stage>
  );
}

function Secondary() {
  return (
    <Stage>
      <div className="w-full max-w-160">
        <Composer
          variant="secondary"
          footer="Secondary surface with default background tokens."
        />
      </div>
    </Stage>
  );
}

function RunState() {
  const [value, setValue] = useState("");
  const run = useRun();
  return (
    <Stage>
      <div className="w-full max-w-160">
        <PromptInput
          value={value}
          onValueChange={setValue}
          status={run.status}
          onSubmit={() => {
            setValue("");
            run.start();
          }}
          onStop={run.stop}
        >
          <PromptInputShell>
            <PromptInputContent>
              <PromptInputTextarea placeholder="Send to see submitted → streaming → ready" />
            </PromptInputContent>
            <PromptInputToolbar>
              <PromptInputToolbarEnd>
                <PromptInputSend />
              </PromptInputToolbarEnd>
            </PromptInputToolbar>
          </PromptInputShell>
          <PromptInputFooter>
            Status-driven send button with stop while generating.
          </PromptInputFooter>
        </PromptInput>
      </div>
    </Stage>
  );
}

interface QueuedPrompt {
  id: string;
  text: string;
}

const QUEUE: QueuedPrompt[] = [
  {
    id: "q1",
    text: "Review the attached mockups before implementing the landing page updates.",
  },
  { id: "q2", text: "Add dark mode support to the settings page." },
  { id: "q3", text: "Refactor the queue item layout to match Codex." },
  { id: "q4", text: "1 attachment" },
];

function Queue() {
  const [queue, setQueue] = useState(QUEUE);
  const [value, setValue] = useState("");
  const remove = (id: string) =>
    setQueue((current) => current.filter((item) => item.id !== id));

  return (
    <Stage>
      <div className="w-full max-w-160">
        <PromptInput
          value={value}
          onValueChange={setValue}
          onSubmit={() => {
            setQueue((current) => [
              ...current,
              { id: `q-${Date.now()}`, text: value.trim() },
            ]);
            setValue("");
          }}
        >
          {queue.length > 0 ? (
            <PromptInputQueue>
              <PromptInputQueueList values={queue} onReorder={setQueue}>
                {queue.map((item) => (
                  <PromptInputQueueItem key={item.id} value={item}>
                    <PromptInputQueueItemHandle />
                    <PromptInputQueueItemBody>
                      <PromptInputQueueItemIcon />
                      <PromptInputQueueItemContent>
                        {item.text}
                      </PromptInputQueueItemContent>
                    </PromptInputQueueItemBody>
                    <PromptInputQueueItemActions>
                      <PromptInputQueueItemRemove
                        onClick={() => remove(item.id)}
                      />
                      <DropdownMenu>
                        <DropdownMenuTrigger
                          render={<PromptInputQueueItemMore />}
                        />
                        <DropdownMenuContent align="end">
                          <DropdownMenuItem
                            onClick={() => {
                              setValue(item.text);
                              remove(item.id);
                            }}
                          >
                            <PencilIcon />
                            Edit prompt
                          </DropdownMenuItem>
                          <DropdownMenuItem
                            onClick={() =>
                              setQueue((current) => {
                                const index = current.indexOf(item);
                                const copy = {
                                  ...item,
                                  id: `${item.id}-${Date.now()}`,
                                };
                                return [
                                  ...current.slice(0, index + 1),
                                  copy,
                                  ...current.slice(index + 1),
                                ];
                              })
                            }
                          >
                            <CopyIcon />
                            Duplicate
                          </DropdownMenuItem>
                          <DropdownMenuItem
                            variant="destructive"
                            onClick={() => remove(item.id)}
                          >
                            <Trash2Icon />
                            Remove from queue
                          </DropdownMenuItem>
                        </DropdownMenuContent>
                      </DropdownMenu>
                    </PromptInputQueueItemActions>
                  </PromptInputQueueItem>
                ))}
              </PromptInputQueueList>
            </PromptInputQueue>
          ) : null}
          <PromptInputShell>
            <PromptInputContent>
              <PromptInputTextarea placeholder="Ask for follow-up changes" />
            </PromptInputContent>
            <PromptInputToolbar>
              <PromptInputToolbarStart>
                <PromptInputAction
                  aria-label="Add attachment"
                  tooltip="Add attachment"
                >
                  <PlusIcon />
                </PromptInputAction>
              </PromptInputToolbarStart>
              <PromptInputToolbarEnd>
                <PromptInputSend />
              </PromptInputToolbarEnd>
            </PromptInputToolbar>
          </PromptInputShell>
        </PromptInput>
      </div>
    </Stage>
  );
}

/* -- Review composer ----------------------------------------------------------- */

const REVIEW_MODELS = [
  { id: "composer-2-5", name: "Composer 2.5", detail: "Fast" },
  { id: "opus-4-8", name: "Opus 4.8", detail: "1M High" },
  { id: "gpt-5-5", name: "GPT-5.5", detail: "1M High" },
] as const;

const PINNABLE_ACTIONS = [
  "agent-browser",
  "ai-sdk",
  "automate",
  "babysit",
  "canvas",
];

function ReviewModelPicker() {
  const [model, setModel] = useState<string>("composer-2-5");
  const [maxMode, setMaxMode] = useState(true);
  const current =
    REVIEW_MODELS.find((item) => item.id === model) ?? REVIEW_MODELS[0];
  return (
    <DropdownMenu>
      <DropdownMenuTrigger
        render={
          <Button
            variant="ghost"
            size="sm"
            aria-label={`Model, ${current.name} ${current.detail}`}
            className="max-w-45 gap-1 px-2 font-normal"
          />
        }
      >
        <span className="truncate">{current.name}</span>{" "}
        <span className="shrink-0 text-muted-foreground">{current.detail}</span>
        <ChevronDownIcon className="text-muted-foreground" />
      </DropdownMenuTrigger>
      <DropdownMenuContent side="top" align="start" className="w-64">
        <DropdownMenuCheckboxItem
          checked={maxMode}
          onCheckedChange={setMaxMode}
        >
          MAX Mode
        </DropdownMenuCheckboxItem>
        <DropdownMenuSeparator />
        <DropdownMenuRadioGroup value={model} onValueChange={setModel}>
          {REVIEW_MODELS.map((item) => (
            <DropdownMenuRadioItem key={item.id} value={item.id}>
              {item.name}
              <span className="font-normal text-muted-foreground">
                {item.detail}
              </span>
            </DropdownMenuRadioItem>
          ))}
        </DropdownMenuRadioGroup>
      </DropdownMenuContent>
    </DropdownMenu>
  );
}

function ProgressRing({ value }: { value: number }) {
  const circumference = 2 * Math.PI * 8;
  return (
    <svg viewBox="0 0 20 20" className="size-5 -rotate-90" aria-hidden>
      <circle
        cx="10"
        cy="10"
        r="8"
        fill="none"
        strokeWidth="2"
        className="stroke-default"
      />
      <circle
        cx="10"
        cy="10"
        r="8"
        fill="none"
        strokeWidth="2"
        strokeLinecap="round"
        strokeDasharray={circumference}
        strokeDashoffset={circumference * (1 - value / 100)}
        className="stroke-foreground"
      />
    </svg>
  );
}

// Shows the mic while the prompt is empty, then a send button beside it.
function ReviewSendControls() {
  const { value } = usePromptInput();
  const hasText = value.trim().length > 0;
  return (
    <>
      <PromptInputAction
        aria-label="Voice input"
        tooltip="Voice input"
        className={
          hasText
            ? "bg-transparent text-muted-foreground hover:bg-default-hover"
            : "bg-foreground text-background hover:bg-foreground/90"
        }
      >
        <MicIcon />
      </PromptInputAction>
      {hasText ? (
        <PromptInputSend className="bg-foreground text-background hover:bg-foreground/90" />
      ) : null}
    </>
  );
}

function ReviewComposer() {
  const [value, setValue] = useState("");
  const run = useRun();
  return (
    <Stage className="items-stretch">
      <div className="mx-auto flex w-full max-w-190 min-w-0 flex-col gap-3">
        <div className="flex flex-wrap items-center gap-1.5">
          <Button variant="outline" size="sm" className="bg-background">
            Review
            <span className="font-semibold text-success-soft-foreground">
              +469
            </span>
            <span className="font-semibold text-danger-soft-foreground">
              -34
            </span>
          </Button>
          <Button
            variant="outline"
            size="sm"
            className="hidden bg-background sm:inline-flex"
          >
            Create Branch &amp; Commit
          </Button>
          <Popover>
            <PopoverTrigger
              render={
                <Button
                  variant="outline"
                  size="icon-sm"
                  aria-label="More actions"
                  className="bg-background"
                />
              }
            >
              <EllipsisIcon />
            </PopoverTrigger>
            <PopoverContent align="start" className="w-80 p-0">
              <Command>
                <CommandInput placeholder="Search actions to pin" />
                <CommandList>
                  <CommandEmpty>No actions found.</CommandEmpty>
                  <CommandGroup>
                    {PINNABLE_ACTIONS.map((action) => (
                      <CommandItem key={action}>{action}</CommandItem>
                    ))}
                  </CommandGroup>
                  <CommandSeparator />
                  <CommandGroup>
                    <CommandItem>
                      Browse Marketplace
                      <ArrowUpRightIcon className="ms-auto" />
                    </CommandItem>
                  </CommandGroup>
                </CommandList>
              </Command>
            </PopoverContent>
          </Popover>
        </div>
        <PromptInput
          layout="compact"
          value={value}
          onValueChange={setValue}
          status={run.status}
          onSubmit={() => {
            setValue("");
            run.start();
          }}
          onStop={run.stop}
        >
          <PromptInputShell>
            <PromptInputContent>
              <PromptInputTextarea placeholder="Send follow-up" />
            </PromptInputContent>
            <PromptInputToolbar>
              <PromptInputToolbarStart>
                <PromptInputAction
                  aria-label="Add context"
                  tooltip="Add context"
                  className="text-muted-foreground"
                >
                  <PlusIcon />
                </PromptInputAction>
              </PromptInputToolbarStart>
              <PromptInputToolbarEnd className="min-w-0 gap-1.5">
                <ReviewModelPicker />
                <ReviewSendControls />
              </PromptInputToolbarEnd>
            </PromptInputToolbar>
          </PromptInputShell>
        </PromptInput>
        <div className="flex items-center justify-between gap-3 px-2 text-xs text-muted-foreground sm:px-4 sm:text-sm">
          <div className="flex items-center gap-3 sm:gap-4">
            <span className="flex items-center gap-1.5">
              <GitBranchIcon className="size-3.5" />
              develop
            </span>
            <span className="flex items-center gap-1.5">
              <MonitorIcon className="size-3.5" />
              Local
            </span>
          </div>
          <div className="flex shrink-0 items-center gap-1.5 sm:gap-2">
            <ProgressRing value={32} />
            <span className="tabular-nums">32%</span>
          </div>
        </div>
      </div>
    </Stage>
  );
}

/* -- Token mentions ------------------------------------------------------------ */

const PEOPLE = [
  { username: "sarahjones", name: "Sarah Jones", color: "accent" },
  { username: "alexmiller", name: "Alex Miller", color: "success" },
  { username: "davidkim", name: "David Kim", color: "warning" },
  { username: "ellagreen", name: "Ella Green", color: "danger" },
  { username: "miahernandez", name: "Mia Hernandez", color: "default" },
] as const;

const COMMANDS = [
  { name: "summarize", description: "Summarize the current thread" },
  { name: "todo", description: "Add a todo list item" },
  { name: "explain", description: "Explain the selected code" },
  { name: "quote", description: "Insert a quote block" },
  { name: "test", description: "Run the test suite" },
];

const INITIAL_TOKENS: PromptInputTokenValue = [
  { type: "text", text: "Ask " },
  { type: "token", text: "@sarahjones", value: "sarahjones" },
  { type: "text", text: " to review the release notes, then " },
  { type: "token", text: "/summarize", value: "summarize" },
  { type: "text", text: " the thread" },
];

function initials(name: string) {
  return name
    .split(" ")
    .map((part) => part[0])
    .join("");
}

function TokenMentions() {
  const tokens = usePromptInputTokens({
    triggers: ["@", "/"],
    defaultValue: INITIAL_TOKENS,
  });
  const run = useRun();
  const query = tokens.query.toLowerCase();
  const people = PEOPLE.filter(
    (person) =>
      person.username.startsWith(query) ||
      person.name.toLowerCase().includes(query),
  );
  const commands = COMMANDS.filter((command) => command.name.startsWith(query));

  return (
    <Stage className="items-center justify-end">
      <div className="flex min-h-85 w-full max-w-160 flex-col justify-end">
        <PromptInput
          status={run.status}
          onStop={run.stop}
          onSubmit={() => {
            tokens.setValue([]);
            run.start();
          }}
        >
          <PromptInputShell>
            <PromptInputContent>
              <PromptInputTokenInput
                tokens={tokens}
                placeholder="Ask anything — @ to mention, / for commands"
              />
            </PromptInputContent>
            <PromptInputToolbar>
              <PromptInputToolbarStart>
                <PromptInputAction
                  aria-label="Attach file"
                  tooltip="Attach file"
                >
                  <PaperclipIcon />
                </PromptInputAction>
              </PromptInputToolbarStart>
              <PromptInputToolbarEnd>
                <PromptInputSend />
              </PromptInputToolbarEnd>
            </PromptInputToolbar>
          </PromptInputShell>
          <PromptInputFooter>{DISCLAIMER}</PromptInputFooter>
        </PromptInput>
        <PromptInputTokenSuggestions tokens={tokens} side="top">
          {tokens.trigger === "@"
            ? people.map((person) => (
                <PromptInputTokenSuggestion
                  key={person.username}
                  onClick={() =>
                    tokens.insertToken(`@${person.username}`, {
                      value: person.username,
                    })
                  }
                >
                  <Avatar size="sm" color={person.color}>
                    <AvatarFallback>{initials(person.name)}</AvatarFallback>
                  </Avatar>
                  <span className="flex min-w-0 flex-col">
                    <span className="truncate">{person.name}</span>
                    <span className="truncate text-xs text-muted-foreground">
                      @{person.username}
                    </span>
                  </span>
                </PromptInputTokenSuggestion>
              ))
            : commands.map((command) => (
                <PromptInputTokenSuggestion
                  key={command.name}
                  onClick={() =>
                    tokens.insertToken(`/${command.name}`, {
                      value: command.name,
                    })
                  }
                >
                  <span className="flex min-w-0 flex-col">
                    <span className="truncate">/{command.name}</span>
                    <span className="truncate text-xs text-muted-foreground">
                      {command.description}
                    </span>
                  </span>
                </PromptInputTokenSuggestion>
              ))}
        </PromptInputTokenSuggestions>
      </div>
    </Stage>
  );
}

/* -- With suggestions ---------------------------------------------------------- */

const SUGGESTIONS = [
  { icon: LayoutTemplateIcon, text: "Design a launch page" },
  { icon: TypeIcon, text: "Summarize meeting notes" },
  { icon: MusicIcon, text: "Generate a sound brief" },
  { icon: DatabaseIcon, text: "Plan a data model" },
];

function WithSuggestions() {
  const [value, setValue] = useState("");
  const run = useRun();
  return (
    <Stage>
      <div className="flex w-full max-w-230 flex-col items-center justify-center gap-6 py-6">
        <div className="flex flex-col items-center gap-2 text-center">
          <h2 className="text-3xl font-normal tracking-tight text-foreground">
            Build something useful with{" "}
            <TextShimmer className="text-muted-foreground">Acme AI</TextShimmer>
          </h2>
          <p className="text-sm text-muted-foreground">
            Start with a prompt, add files, or pick a suggestion to shape the
            first response.
          </p>
        </div>
        <PromptInput
          className="max-w-195"
          value={value}
          onValueChange={setValue}
          status={run.status}
          onStop={run.stop}
          onSubmit={() => {
            setValue("");
            run.start();
          }}
        >
          <PromptInputShell className="shadow-overlay">
            <PromptInputContent>
              <PromptInputTextarea
                className="min-h-19"
                placeholder="Describe an app, workflow, or interface..."
              />
            </PromptInputContent>
            <PromptInputToolbar>
              <PromptInputToolbarStart>
                <PromptInputAction aria-label="Use voice" tooltip="Use voice">
                  <MicIcon />
                </PromptInputAction>
                <PromptInputAction
                  aria-label="Add context"
                  tooltip="Add context"
                >
                  <PlusIcon />
                </PromptInputAction>
              </PromptInputToolbarStart>
              <PromptInputToolbarEnd>
                <PromptInputSend />
              </PromptInputToolbarEnd>
            </PromptInputToolbar>
          </PromptInputShell>
        </PromptInput>
        <PromptSuggestion className="max-w-140">
          <PromptSuggestionItems>
            {SUGGESTIONS.map((suggestion) => (
              <PromptSuggestionItem
                key={suggestion.text}
                onClick={() => setValue(suggestion.text)}
              >
                <suggestion.icon />
                {suggestion.text}
              </PromptSuggestionItem>
            ))}
          </PromptSuggestionItems>
        </PromptSuggestion>
      </div>
    </Stage>
  );
}

export const stories: StoryFile = {
  description:
    "A composable AI prompt composer with attachments, toolbar actions, send states, queued prompts, inline tokens, and drag-and-drop support.",
  layout: "padded",
  stories: [
    {
      name: "Usage",
      description:
        "Stacked composer: attach (or drop files on the shell), pick a model, send. Enter sends, Shift+Enter adds a line.",
      render: Usage,
    },
    {
      name: "Compact",
      description:
        "Starts as a one-row pill and becomes the stacked card once the text wraps or a file is attached.",
      render: Compact,
    },
    {
      name: "Inline",
      description:
        "Attach, field and send stay in one row while the field grows with the text.",
      render: Inline,
    },
    {
      name: "Queue",
      description:
        "Queued follow-ups above the composer. Drag the grip (or focus it and press Up/Down) to reorder; actions show on hover.",
      render: Queue,
    },
    {
      name: "Review composer",
      description:
        "Workflow controls above a compact composer, with a model picker and a status line.",
      render: ReviewComposer,
    },
    {
      name: "Run state",
      description:
        "submitted → streaming → ready. The send button turns into stop while a response generates.",
      render: RunState,
    },
    {
      name: "Secondary",
      description: "The secondary variant for composers on a default surface.",
      render: Secondary,
    },
    {
      name: "Token mentions",
      description:
        "Type @ to mention a teammate or / for a command; the pick becomes an inline token.",
      render: TokenMentions,
    },
    {
      name: "With suggestions",
      description: "An empty-state composer with starter prompts.",
      render: WithSuggestions,
    },
  ],
};
