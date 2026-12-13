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
import { CodeBlock } from "@/components/ui/code-block";
import {
  CollapsibleContent,
  CollapsibleIndicator,
} from "@/components/ui/collapsible";
import { TextShimmer } from "@/components/ui/text-shimmer";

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
//
// Composition: ChatTool > ChatToolTrigger (ChatToolStatusIcon, label text,
// ChatToolName) + ChatToolContent (ChatToolArgs / ChatToolResult /
// ChatToolError, each with an optional ChatToolLabel and a ChatToolCode;
// ChatToolApproval with ChatToolReject and ChatToolApprove; ChatToolMeta).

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
  setHasContent: (hasContent: boolean) => void;
}

const ChatToolContext = React.createContext<ChatToolContextValue>({
  state: "output-available",
  active: false,
  expandable: true,
  setHasContent: () => {},
});

const ChatToolGroupContext = React.createContext({ active: false });

const chatToolCardClassName =
  "w-full overflow-hidden rounded-xl border border-default";

const chatToolTriggerClassName =
  "group/collapsible-trigger flex min-h-9 w-full cursor-pointer items-center justify-between gap-2 px-3 py-2 text-start text-xs font-normal text-foreground no-highlight outline-none hover:bg-default active:bg-default disabled:status-disabled data-disabled:status-disabled";

const chatToolLabelClassName = "flex min-w-0 items-center gap-2";

// A section of the body (args, result, error): compact text, with an optional
// ChatToolLabel on top.
const chatToolSectionClassName = "text-xs";

// The running label: text and icon at 45% with the highlight sweeping the text.
function ChatToolShimmer({ children }: { children: React.ReactNode }) {
  return (
    <TextShimmer className="inline-flex min-w-0 items-center gap-2 motion-safe:[&_svg]:opacity-45">
      {children}
    </TextShimmer>
  );
}

// Whether a ChatToolContent is among these children (fragments included).
// This lets the first render, on the server too, know the card can open.
function hasContentChild(children: React.ReactNode): boolean {
  return React.Children.toArray(children).some(
    (child) =>
      React.isValidElement<{ children?: React.ReactNode }>(child) &&
      (child.type === ChatToolContent ||
        (child.type === React.Fragment &&
          hasContentChild(child.props.children))),
  );
}

// The root owns the tool call's state. It can open only when it has a
// ChatToolContent: a direct child, or one nested in another component (which
// registers itself once mounted). Without one, the trigger is disabled and
// has no chevron.
function ChatTool({
  state = "output-available",
  active,
  expandable,
  disabled,
  className,
  children,
  ...props
}: CollapsiblePrimitive.Root.Props & {
  /** Where the call is in its lifecycle. Sets the status icon and colors. */
  state?: ChatToolState;
  /** Shimmers the trigger label. Defaults to true while streaming or running. */
  active?: boolean;
  /** Whether the card can open. Defaults to whether it has a ChatToolContent. */
  expandable?: boolean;
}) {
  const [hasMountedContent, setHasContent] = React.useState(false);
  const isExpandable =
    expandable ?? (hasMountedContent || hasContentChild(children));
  const isActive =
    active ?? (state === "input-streaming" || state === "input-available");

  return (
    <ChatToolContext
      value={{
        state,
        active: isActive,
        expandable: isExpandable,
        setHasContent,
      }}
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
        {children}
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

// The tool name in the trigger, in medium weight; truncates when it's long.
function ChatToolName({ className, ...props }: React.ComponentProps<"span">) {
  return (
    <span
      data-slot="chat-tool-name"
      className={cn("min-w-0 truncate font-medium", className)}
      {...props}
    />
  );
}

function ChatToolContent({
  children,
  ...props
}: CollapsiblePrimitive.Panel.Props) {
  const { expandable, setHasContent } = React.use(ChatToolContext);

  // Content nested in another component isn't a direct child of the root, so
  // it tells the root it's there (before paint).
  React.useLayoutEffect(() => {
    setHasContent(true);
    return () => setHasContent(false);
  }, [setHasContent]);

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

// 10px uppercase label at the top of a section.
function ChatToolLabel({ className, ...props }: React.ComponentProps<"div">) {
  return (
    <div
      data-slot="chat-tool-label"
      className={cn(
        "mb-1 text-[10px] font-medium tracking-wide text-muted-foreground uppercase",
        className,
      )}
      {...props}
    />
  );
}

// The compact code block for an input or output. Compose CodeBlockContent
// (and any other CodeBlock part) inside it. It keeps CodeBlock's
// `data-slot="code-block"`, which the CodeBlock parts select on.
function ChatToolCode({
  className,
  ...props
}: React.ComponentProps<typeof CodeBlock>) {
  return <CodeBlock size="sm" className={cn("my-1", className)} {...props} />;
}

function ChatToolArgs({ className, ...props }: React.ComponentProps<"div">) {
  return (
    <div
      data-slot="chat-tool-args"
      className={cn(chatToolSectionClassName, className)}
      {...props}
    />
  );
}

function ChatToolResult({ className, ...props }: React.ComponentProps<"div">) {
  return (
    <div
      data-slot="chat-tool-result"
      className={cn(chatToolSectionClassName, className)}
      {...props}
    />
  );
}

function ChatToolError({ className, ...props }: React.ComponentProps<"div">) {
  return (
    <div
      data-slot="chat-tool-error"
      className={cn(chatToolSectionClassName, "text-danger", className)}
      {...props}
    />
  );
}

// The approve/reject row. Rendered only in the `requires-action` state, so it
// goes away on its own once the call moves on.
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
      className={cn("flex items-center justify-end gap-2 pt-3", className)}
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
  ChatToolApprove,
  ChatToolArgs,
  ChatToolCode,
  ChatToolContent,
  ChatToolError,
  ChatToolGroup,
  ChatToolGroupContent,
  ChatToolGroupTrigger,
  ChatToolLabel,
  ChatToolMeta,
  ChatToolName,
  ChatToolReject,
  ChatToolResult,
  type ChatToolState,
  ChatToolStatusIcon,
  ChatToolTrigger,
};
