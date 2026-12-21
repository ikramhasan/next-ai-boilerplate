"use client";

import { cn } from "cn";
import { CheckIcon, CopyIcon } from "lucide-react";
import { useTranslations } from "next-intl";
import * as React from "react";
import { Button } from "@/components/ui/button";
import {
  Tooltip,
  TooltipContent,
  TooltipTrigger,
} from "@/components/ui/tooltip";

// HeroUI Pro ChatMessageActions: a row of 32px ghost icon buttons with no gap,
// muted 16px icons, and a tooltip (the action's label) on each. Inside a
// `MessageFooter` the row is dimmed to 50% until the message is hovered or an
// action is focused (that lives in `message.tsx`). The copy action swaps its
// icon for a check for 2s with a 300ms blur-and-scale crossfade (scale 0.25,
// 4px blur), like the code block's copy button. Feedback actions take
// `aria-pressed`: the pressed one turns foreground with a filled icon.

function ChatMessageActions({
  className,
  ...props
}: React.ComponentProps<"div">) {
  return (
    <div
      data-slot="chat-message-actions"
      className={cn("flex items-start", className)}
      {...props}
    />
  );
}

function ChatMessageAction({
  tooltip,
  variant = "ghost",
  size = "icon-sm",
  className,
  children,
  ...props
}: React.ComponentProps<typeof Button> & {
  /** Tooltip content. Defaults to `aria-label`; `false` hides it. */
  tooltip?: React.ReactNode;
}) {
  const label = tooltip ?? props["aria-label"];
  const buttonProps = {
    "data-slot": "chat-message-action",
    variant,
    size,
    className: cn(
      "text-muted-foreground aria-pressed:text-foreground aria-pressed:[&_svg]:fill-current",
      className,
    ),
    ...props,
  };

  if (
    label === false ||
    label === null ||
    label === undefined ||
    label === ""
  ) {
    return <Button {...buttonProps}>{children}</Button>;
  }

  return (
    <Tooltip>
      <TooltipTrigger render={<Button {...buttonProps} />}>
        {children}
      </TooltipTrigger>
      <TooltipContent>{label}</TooltipContent>
    </Tooltip>
  );
}

function ChatMessageCopyAction({
  value,
  icon,
  copiedIcon,
  "aria-label": ariaLabelProp,
  className,
  onClick,
  ...props
}: Omit<React.ComponentProps<typeof ChatMessageAction>, "children"> & {
  /** Text written to the clipboard. */
  value: string;
  /** Icon shown before copying. */
  icon?: React.ReactNode;
  /** Icon shown for 2s after copying. */
  copiedIcon?: React.ReactNode;
}) {
  const t = useTranslations("common.actions");
  const ariaLabel = ariaLabelProp ?? t("copy");
  const [copied, setCopied] = React.useState(false);

  React.useEffect(() => {
    if (!copied) {
      return;
    }

    const timeout = setTimeout(() => setCopied(false), 2000);
    return () => clearTimeout(timeout);
  }, [copied]);

  return (
    <>
      <ChatMessageAction
        data-copied={copied || undefined}
        aria-label={ariaLabel}
        className={cn(
          "grid [&>span]:col-start-1 [&>span]:row-start-1 [&>span]:flex [&>span]:size-4 [&>span]:items-center [&>span]:justify-center [&>span]:[transition:opacity_300ms_var(--ease-out-quart),scale_300ms_var(--ease-out-quart),filter_300ms_var(--ease-out-quart)] [&>span]:motion-reduce:[transition:opacity_150ms_linear] data-copied:[&>[data-slot=chat-message-actions-copy-icon]]:scale-25 data-copied:[&>[data-slot=chat-message-actions-copy-icon]]:opacity-0 data-copied:[&>[data-slot=chat-message-actions-copy-icon]]:blur-[4px] not-data-copied:[&>[data-slot=chat-message-actions-copied-icon]]:scale-25 not-data-copied:[&>[data-slot=chat-message-actions-copied-icon]]:opacity-0 not-data-copied:[&>[data-slot=chat-message-actions-copied-icon]]:blur-[4px] motion-reduce:[&>span]:scale-100! motion-reduce:[&>span]:blur-none!",
          className,
        )}
        onClick={(event) => {
          onClick?.(event);
          navigator.clipboard
            .writeText(value)
            .then(() => setCopied(true))
            .catch(() => {});
        }}
        {...props}
      >
        {/* Defaults here, not in the parameters: the React Compiler cannot
            compile an element as a parameter's default yet. */}
        <span data-slot="chat-message-actions-copy-icon" aria-hidden="true">
          {icon === undefined ? <CopyIcon /> : icon}
        </span>
        <span data-slot="chat-message-actions-copied-icon" aria-hidden="true">
          {copiedIcon === undefined ? <CheckIcon /> : copiedIcon}
        </span>
      </ChatMessageAction>
      <span aria-live="polite" className="sr-only">
        {copied ? t("copied") : ""}
      </span>
    </>
  );
}

export { ChatMessageAction, ChatMessageActions, ChatMessageCopyAction };
