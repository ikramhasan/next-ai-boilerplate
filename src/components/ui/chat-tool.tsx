"use client";

import { Collapsible as CollapsiblePrimitive } from "@base-ui/react/collapsible";
import { cn } from "cn";
import {
  CircleAlertIcon,
  CircleCheckIcon,
  CircleXIcon,
  WrenchIcon,
} from "lucide-react";
import * as React from "react";
import { Button } from "@/components/ui/button";
import {
  CodeBlock,
  CodeBlockContent,
  CodeBlockLine,
} from "@/components/ui/code-block";
import {
  CollapsibleContent,
  CollapsibleIndicator,
} from "@/components/ui/collapsible";
import { TextShimmer } from "@/components/ui/text-shimmer";
import { useHighlightedCode } from "@/hooks/use-highlighted-code";

// HeroUI Pro ChatTool: a collapsible tool-call card with a 1px `default`
// border and a 12px radius (30% `danger` when failed, 40% `warning` when it
// needs approval). The trigger is a 36px row (12px inline, 8px block padding)
// of 12px text: a 14px status icon, the prefix, and the tool name in medium
// weight, with a 14px muted chevron at the end. Hovering or pressing it fills
// it with `default`; keyboard focus rings the whole card. While the input
// streams or the tool runs, the label shimmers (TextShimmer). The body is
// padded 12px with 4px between sections; inputs and outputs are compact JSON
// code blocks (`CodeBlock size="sm"`, 11px on 20px lines) with 4px block
// margins, under optional 10px uppercase labels. Approvals end in small
// secondary/primary buttons. The panel opens with the HeroUI disclosure motion
// (height 200ms ease-out-quad, opacity 200ms ease-out, chevron -180deg in
// 250ms). A tool without content can't expand: its trigger is disabled and has
// no chevron. ChatToolGroup wraps consecutive tool calls in the same card.

type ChatToolState =
  | "input-streaming"
  | "input-available"
  | "output-available"
  | "output-error"
  | "requires-action";

interface ChatToolContextValue {
  state: ChatToolState;
  active: boolean;
  expandable: boolean;
}

const ChatToolContext = React.createContext<ChatToolContextValue>({
  state: "output-available",
  active: false,
  expandable: true,
});

const ChatToolGroupContext = React.createContext({ active: false });

// Tool values render as pretty-printed JSON; strings render as they are.
function formatToolValue(value: unknown) {
  if (value === null) return "null";
  if (value === undefined) return "";
  if (typeof value === "string") return value;
  try {
    return JSON.stringify(value, null, 2);
  } catch {
    return String(value);
  }
}

const chatToolCardClassName =
  "w-full overflow-hidden rounded-xl border border-default";

const chatToolTriggerClassName =
  "group/collapsible-trigger flex min-h-9 w-full cursor-pointer items-center justify-between gap-2 px-3 py-2 text-start text-xs font-normal text-foreground no-highlight outline-none hover:bg-default active:bg-default disabled:status-disabled data-disabled:status-disabled";

const chatToolLabelClassName = "flex min-w-0 items-center gap-2";

// The running label: text and icon at 45% with the highlight sweeping the text.
function ChatToolShimmer({ children }: { children: React.ReactNode }) {
  return (
    <TextShimmer className="inline-flex min-w-0 items-center gap-2 motion-safe:[&_svg]:opacity-45">
      {children}
    </TextShimmer>
  );
}

function ChatTool({
  state = "output-available",
  toolName,
  triggerPrefix,
  input,
  output,
  argsText,
  errorText,
  toolCallId,
  onApprove,
  onReject,
  approveLabel = "Approve",
  rejectLabel = "Reject",
  active,
  expandable,
  disabled,
  className,
  children,
  ...props
}: CollapsiblePrimitive.Root.Props & {
  /** Where the call is in its lifecycle. Sets the status icon and colors. */
  state?: ChatToolState;
  /** Tool name, shown in medium weight after `triggerPrefix`. */
  toolName?: string;
  /** Label before the tool name, such as "Used tool: ". */
  triggerPrefix?: React.ReactNode;
  /** Tool input, rendered as JSON. */
  input?: unknown;
  /** Tool output, rendered as JSON. */
  output?: unknown;
  /** Preformatted input text, for partial JSON while the input streams. */
  argsText?: string;
  /** Error details for the `output-error` state. */
  errorText?: string;
  /** Tool call id, shown in mono below the content. */
  toolCallId?: string;
  /** Shows the approve action in the `requires-action` state. */
  onApprove?: () => void;
  /** Shows the reject action in the `requires-action` state. */
  onReject?: () => void;
  approveLabel?: React.ReactNode;
  rejectLabel?: React.ReactNode;
  /** Shimmers the trigger label. Defaults to true while streaming or running. */
  active?: boolean;
  /** Whether the card can open. Defaults to true when there is content. */
  expandable?: boolean;
}) {
  const hasArgs =
    argsText !== undefined
      ? argsText.trim() !== ""
      : input !== undefined && formatToolValue(input) !== "";
  const hasOutput = output !== undefined && formatToolValue(output) !== "";
  const hasApproval =
    state === "requires-action" && Boolean(onApprove || onReject);
  const hasContent =
    hasArgs || hasOutput || Boolean(errorText) || hasApproval || !!toolCallId;
  const isExpandable = expandable ?? (Boolean(children) || hasContent);
  const isActive =
    active ?? (state === "input-streaming" || state === "input-available");

  return (
    <ChatToolContext
      value={{ state, active: isActive, expandable: isExpandable }}
    >
      <CollapsiblePrimitive.Root
        data-slot="chat-tool"
        data-state={state}
        data-active={isActive || undefined}
        data-expandable={isExpandable || undefined}
        disabled={disabled || !isExpandable}
        className={cn(
          chatToolCardClassName,
          "has-[>[data-slot=chat-tool-trigger]:focus-visible]:focus-ring data-[state=output-error]:border-danger/30 data-[state=requires-action]:border-warning/40",
          className,
        )}
        {...props}
      >
        {children ?? (
          <>
            <ChatToolTrigger>
              <ChatToolStatusIcon />
              {triggerPrefix || toolName ? (
                <span
                  data-slot="chat-tool-trigger-title"
                  className={chatToolLabelClassName}
                >
                  {triggerPrefix}
                  {toolName ? (
                    <span
                      data-slot="chat-tool-trigger-name"
                      className="min-w-0 truncate font-medium"
                    >
                      {toolName}
                    </span>
                  ) : null}
                </span>
              ) : null}
            </ChatToolTrigger>
            <ChatToolContent>
              <ChatToolArgs argsText={argsText} input={input} />
              <ChatToolResult value={output} />
              <ChatToolError errorText={errorText} />
              {hasApproval ? (
                <ChatToolApproval>
                  <ChatToolApprovalActions>
                    {onReject ? (
                      <ChatToolReject onClick={onReject}>
                        {rejectLabel}
                      </ChatToolReject>
                    ) : null}
                    {onApprove ? (
                      <ChatToolApprove onClick={onApprove}>
                        {approveLabel}
                      </ChatToolApprove>
                    ) : null}
                  </ChatToolApprovalActions>
                </ChatToolApproval>
              ) : null}
              {toolCallId ? <ChatToolMeta>{toolCallId}</ChatToolMeta> : null}
            </ChatToolContent>
          </>
        )}
      </CollapsiblePrimitive.Root>
    </ChatToolContext>
  );
}

function ChatToolTrigger({
  className,
  children,
  ...props
}: CollapsiblePrimitive.Trigger.Props) {
  const { active, expandable } = React.use(ChatToolContext);

  return (
    <CollapsiblePrimitive.Trigger
      data-slot="chat-tool-trigger"
      data-expandable={expandable ? undefined : "false"}
      className={cn(
        chatToolTriggerClassName,
        "data-[expandable=false]:cursor-default data-[expandable=false]:bg-transparent",
        className,
      )}
      {...props}
    >
      <span
        data-slot="chat-tool-trigger-label"
        className={chatToolLabelClassName}
      >
        {active ? <ChatToolShimmer>{children}</ChatToolShimmer> : children}
      </span>
      {expandable ? (
        <CollapsibleIndicator
          data-slot="chat-tool-indicator"
          className="size-3.5 text-muted-foreground"
        />
      ) : null}
    </CollapsiblePrimitive.Trigger>
  );
}

const statusIcons: Record<ChatToolState, typeof WrenchIcon> = {
  "input-streaming": WrenchIcon,
  "input-available": WrenchIcon,
  "output-available": CircleCheckIcon,
  "output-error": CircleXIcon,
  "requires-action": CircleAlertIcon,
};

// The state's icon in its color. Pass an icon as children to replace it.
function ChatToolStatusIcon({
  className,
  children,
  ...props
}: React.ComponentProps<"span">) {
  const { state } = React.use(ChatToolContext);
  const Icon = statusIcons[state];

  return (
    <span
      data-slot="chat-tool-status"
      data-state={state}
      className={cn(
        "inline-flex size-3.5 shrink-0 items-center justify-center text-muted-foreground data-[state=output-available]:text-success data-[state=output-error]:text-danger data-[state=requires-action]:text-warning [&>svg]:size-3.5 [&>svg]:shrink-0",
        className,
      )}
      {...props}
    >
      {children ?? (
        <Icon data-slot="chat-tool-status-icon" aria-hidden="true" />
      )}
    </span>
  );
}

function ChatToolContent({
  children,
  ...props
}: CollapsiblePrimitive.Panel.Props) {
  const { expandable } = React.use(ChatToolContext);

  if (!expandable) {
    return null;
  }

  return (
    <CollapsibleContent data-slot="chat-tool-content" {...props}>
      <div
        data-slot="chat-tool-content-body"
        className="flex flex-col gap-1 p-3"
      >
        {children}
      </div>
    </CollapsibleContent>
  );
}

// 10px uppercase label above an input, output, or error.
function ChatToolLabel({ children }: { children: React.ReactNode }) {
  return (
    <div
      data-slot="chat-tool-label"
      className="mb-1 text-[10px] font-medium tracking-wide text-muted-foreground uppercase"
    >
      {children}
    </div>
  );
}

// Highlighted JSON in the compact code block. Code lines are positional (line
// N is always line N and never moves), so the index is a stable key.
function ChatToolCode({ code }: { code: string }) {
  const lines = useHighlightedCode(code, "json");

  return (
    <CodeBlock size="sm" className="my-1">
      <CodeBlockContent>
        {lines.map((line, index) => (
          <CodeBlockLine key={index}>{line}</CodeBlockLine>
        ))}
      </CodeBlockContent>
    </CodeBlock>
  );
}

function ChatToolArgs({
  input,
  argsText,
  label,
  className,
  children,
  ...props
}: React.ComponentProps<"div"> & {
  /** Tool input, rendered as JSON. */
  input?: unknown;
  /** Preformatted input text; takes precedence over `input`. */
  argsText?: string;
  label?: React.ReactNode;
}) {
  const code = argsText ?? formatToolValue(input);

  if (!children && !code) {
    return null;
  }

  return (
    <div
      data-slot="chat-tool-args"
      className={cn("text-xs", className)}
      {...props}
    >
      {label ? <ChatToolLabel>{label}</ChatToolLabel> : null}
      {children ?? <ChatToolCode code={code} />}
    </div>
  );
}

// Hidden in the `output-error` state.
function ChatToolResult({
  value,
  label,
  className,
  children,
  ...props
}: React.ComponentProps<"div"> & {
  /** Tool output, rendered as JSON. */
  value?: unknown;
  label?: React.ReactNode;
}) {
  const { state } = React.use(ChatToolContext);
  const code = formatToolValue(value);

  if (state === "output-error" || (!children && !code)) {
    return null;
  }

  return (
    <div
      data-slot="chat-tool-result"
      className={cn("text-xs", className)}
      {...props}
    >
      {label ? <ChatToolLabel>{label}</ChatToolLabel> : null}
      {children ?? <ChatToolCode code={code} />}
    </div>
  );
}

// Shown in the `output-error` state, or whenever it has an error to show.
function ChatToolError({
  errorText,
  label,
  className,
  children,
  ...props
}: React.ComponentProps<"div"> & {
  errorText?: string;
  label?: React.ReactNode;
}) {
  const { state } = React.use(ChatToolContext);

  if (state !== "output-error" && !errorText && !children) {
    return null;
  }

  return (
    <div
      data-slot="chat-tool-error"
      className={cn("text-xs text-danger", className)}
      {...props}
    >
      {label ? <ChatToolLabel>{label}</ChatToolLabel> : null}
      {children ?? errorText}
    </div>
  );
}

// Shown only in the `requires-action` state.
function ChatToolApproval({
  className,
  ...props
}: React.ComponentProps<"div">) {
  const { state } = React.use(ChatToolContext);

  if (state !== "requires-action") {
    return null;
  }

  return (
    <div
      data-slot="chat-tool-approval"
      className={cn("flex flex-col gap-2 pt-3", className)}
      {...props}
    />
  );
}

function ChatToolApprovalActions({
  className,
  ...props
}: React.ComponentProps<"div">) {
  return (
    <div
      data-slot="chat-tool-approval-actions"
      className={cn("flex items-center justify-end gap-2", className)}
      {...props}
    />
  );
}

function ChatToolApprove({
  variant = "default",
  size = "sm",
  ...props
}: React.ComponentProps<typeof Button>) {
  return (
    <Button
      data-slot="chat-tool-approve"
      variant={variant}
      size={size}
      {...props}
    />
  );
}

function ChatToolReject({
  variant = "secondary",
  size = "sm",
  ...props
}: React.ComponentProps<typeof Button>) {
  return (
    <Button
      data-slot="chat-tool-reject"
      variant={variant}
      size={size}
      {...props}
    />
  );
}

// The tool call id, in mono under a separator.
function ChatToolMeta({ className, ...props }: React.ComponentProps<"div">) {
  return (
    <div
      data-slot="chat-tool-meta"
      className={cn(
        "border-t border-default pt-2 font-mono text-xs text-muted-foreground",
        className,
      )}
      {...props}
    />
  );
}

function ChatToolGroup({
  active = false,
  className,
  ...props
}: CollapsiblePrimitive.Root.Props & {
  /** Shimmers the group label while its tools run. */
  active?: boolean;
}) {
  return (
    <ChatToolGroupContext value={{ active }}>
      <CollapsiblePrimitive.Root
        data-slot="chat-tool-group"
        data-active={active || undefined}
        className={cn(
          chatToolCardClassName,
          "has-[>[data-slot=chat-tool-group-trigger]:focus-visible]:focus-ring",
          className,
        )}
        {...props}
      />
    </ChatToolGroupContext>
  );
}

function ChatToolGroupTrigger({
  className,
  children,
  ...props
}: CollapsiblePrimitive.Trigger.Props) {
  const { active } = React.use(ChatToolGroupContext);

  return (
    <CollapsiblePrimitive.Trigger
      data-slot="chat-tool-group-trigger"
      className={cn(chatToolTriggerClassName, className)}
      {...props}
    >
      <span
        data-slot="chat-tool-group-trigger-label"
        className={chatToolLabelClassName}
      >
        {active ? <ChatToolShimmer>{children}</ChatToolShimmer> : children}
      </span>
      <CollapsibleIndicator
        data-slot="chat-tool-group-indicator"
        className="size-3.5 text-muted-foreground"
      />
    </CollapsiblePrimitive.Trigger>
  );
}

function ChatToolGroupContent({
  children,
  ...props
}: CollapsiblePrimitive.Panel.Props) {
  return (
    <CollapsibleContent data-slot="chat-tool-group-content" {...props}>
      <div
        data-slot="chat-tool-group-content-body"
        className="flex flex-col gap-1.5 p-3"
      >
        {children}
      </div>
    </CollapsibleContent>
  );
}

export {
  ChatTool,
  ChatToolApproval,
  ChatToolApprovalActions,
  ChatToolApprove,
  ChatToolArgs,
  ChatToolContent,
  ChatToolError,
  ChatToolGroup,
  ChatToolGroupContent,
  ChatToolGroupTrigger,
  ChatToolMeta,
  ChatToolReject,
  ChatToolResult,
  type ChatToolState,
  ChatToolStatusIcon,
  ChatToolTrigger,
};
