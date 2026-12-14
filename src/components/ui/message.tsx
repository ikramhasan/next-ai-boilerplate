import { cn } from "cn";
import * as React from "react";

// HeroUI Pro ChatMessage: the assistant turn is a row (avatar on top, body
// column, 12px gap, 8px block padding), the user turn stacks to the end. The
// footer holds the message actions, dimmed to 50% until the message is hovered
// or an action is focused.
function MessageGroup({ className, ...props }: React.ComponentProps<"div">) {
  return (
    <div
      data-slot="message-group"
      className={cn("flex min-w-0 flex-col gap-2", className)}
      {...props}
    />
  );
}

function Message({
  className,
  align = "start",
  ...props
}: React.ComponentProps<"div"> & { align?: "start" | "end" }) {
  return (
    <div
      data-slot="message"
      data-align={align}
      className={cn(
        "group/message relative flex w-full min-w-0 items-start gap-3 text-sm leading-relaxed text-foreground data-[align=end]:flex-row-reverse",
        align === "start" && "py-2",
        className,
      )}
      {...props}
    />
  );
}

function MessageAvatar({ className, ...props }: React.ComponentProps<"div">) {
  return (
    <div
      data-slot="message-avatar"
      className={cn(
        "flex size-8 shrink-0 items-center justify-center self-start overflow-hidden rounded-full bg-default text-xs font-medium text-default-foreground *:data-[slot=avatar]:size-full",
        className,
      )}
      {...props}
    />
  );
}

function MessageContent({ className, ...props }: React.ComponentProps<"div">) {
  return (
    <div
      data-slot="message-content"
      className={cn(
        "flex w-full min-w-0 flex-1 flex-col gap-2 wrap-break-word group-data-[align=end]/message:items-end",
        className,
      )}
      {...props}
    />
  );
}

function MessageHeader({ className, ...props }: React.ComponentProps<"div">) {
  return (
    <div
      data-slot="message-header"
      className={cn(
        "flex max-w-full min-w-0 items-center gap-1.5 px-4 text-xs font-medium text-muted-foreground group-has-data-[variant=ghost]/message:px-0",
        className,
      )}
      {...props}
    />
  );
}

function MessageFooter({ className, ...props }: React.ComponentProps<"div">) {
  return (
    <div
      data-slot="message-footer"
      className={cn(
        "flex max-w-full min-w-0 items-center px-4 text-xs font-medium text-muted-foreground group-has-data-[variant=ghost]/message:px-0 group-data-[align=end]/message:justify-end",
        // Action row: 50% until the message is hovered or an action is focused.
        // Touch screens have no hover, so there it stays at full strength.
        "has-[button,a]:items-start has-[button,a]:px-0 has-[button,a]:opacity-50 has-[button,a]:transition-opacity has-[button,a]:duration-150 has-[button,a]:focus-within:opacity-100 has-[button,a]:group-hover/message:opacity-100 has-[[aria-expanded=true]]:opacity-100 motion-reduce:transition-none pointer-coarse:has-[button,a]:opacity-100 [&_[data-slot=button]]:text-muted-foreground",
        className,
      )}
      {...props}
    />
  );
}

export {
  Message,
  MessageAvatar,
  MessageContent,
  MessageFooter,
  MessageGroup,
  MessageHeader,
};
