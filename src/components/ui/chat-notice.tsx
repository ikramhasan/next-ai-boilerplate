import { mergeProps } from "@base-ui/react/merge-props";
import { useRender } from "@base-ui/react/use-render";
import { cn } from "cn";
import type { ComponentProps } from "react";

// Chat notice: a quiet inline line inside the thread for facts that aren't
// errors ("You stopped this response", "Answered by Haiku because the first
// model declined", "Earlier messages were summarised"). 12px muted text on
// 16px lines with an optional 14px icon and an inline link-style action; no
// surface, no border, so it reads as part of the thread rather than as a
// message. `align="center"` adds hairline rules either side, for notices that
// sit between turns ("Earlier messages were summarised"). It is a `status`
// region, so a notice that appears while you wait is announced politely.
//
//   <ChatNotice>
//     <ChatNoticeIcon><SquareIcon /></ChatNoticeIcon>
//     You stopped this response.
//     <ChatNoticeAction onClick={resume}>Continue</ChatNoticeAction>
//   </ChatNotice>

function ChatNotice({
  align = "start",
  className,
  ...props
}: ComponentProps<"div"> & {
  /** `center` adds rules either side; use it between turns. */
  align?: "start" | "center";
}) {
  return (
    <div
      role="status"
      data-slot="chat-notice"
      data-align={align}
      className={cn(
        "flex w-full min-w-0 items-start gap-1.5 text-xs leading-4 text-pretty text-muted-foreground",
        "data-[align=center]:items-center data-[align=center]:justify-center data-[align=center]:gap-2 data-[align=center]:text-center data-[align=center]:before:h-px data-[align=center]:before:min-w-6 data-[align=center]:before:flex-1 data-[align=center]:before:bg-separator data-[align=center]:after:h-px data-[align=center]:after:min-w-6 data-[align=center]:after:flex-1 data-[align=center]:after:bg-separator",
        className,
      )}
      {...props}
    />
  );
}

// The text, when the notice has an icon or action next to it. Plain text
// children work too.
function ChatNoticeText({ className, ...props }: ComponentProps<"span">) {
  return (
    <span
      data-slot="chat-notice-text"
      className={cn(
        "min-w-0 wrap-break-word in-data-[align=center]:max-w-[80%]",
        className,
      )}
      {...props}
    />
  );
}

function ChatNoticeIcon({ className, ...props }: ComponentProps<"span">) {
  return (
    <span
      data-slot="chat-notice-icon"
      aria-hidden="true"
      className={cn(
        "flex h-4 shrink-0 items-center [&>svg]:size-3.5 [&>svg]:shrink-0",
        className,
      )}
      {...props}
    />
  );
}

// Inline text button in foreground at medium weight, underlined on hover.
// Its hit area grows to 24px tall without moving the line.
function ChatNoticeAction({
  className,
  render,
  type,
  ...props
}: useRender.ComponentProps<"button">) {
  return useRender({
    defaultTagName: "button",
    render,
    props: mergeProps<"button">(
      {
        type: render ? type : (type ?? "button"),
        className: cn(
          "relative shrink-0 cursor-pointer rounded-sm font-medium text-foreground/86 underline-offset-2 no-highlight outline-none touch-target [transition:color_150ms_var(--ease-out-quint)] hover:text-foreground hover:underline focus-visible:focus-ring motion-reduce:transition-none",
          className,
        ),
      },
      props,
    ),
    state: { slot: "chat-notice-action" },
  });
}

export { ChatNotice, ChatNoticeAction, ChatNoticeIcon, ChatNoticeText };
