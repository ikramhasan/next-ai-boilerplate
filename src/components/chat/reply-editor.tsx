"use client";

import { cn } from "cn";
import { ArrowUpIcon, PlusIcon, Trash2Icon, XIcon } from "lucide-react";
import { useTranslations } from "next-intl";
import { type ReactNode, type RefObject, useEffect, useRef } from "react";
import { Button } from "@/components/ui/button";
import {
  Tooltip,
  TooltipContent,
  TooltipTrigger,
} from "@/components/ui/tooltip";
import { onEnter } from "./enter-key";
import type { Replies } from "./use-replies";

/*
 * Writing a reply to a passage: one field with "add to the message" (or
 * "delete", for one already added) and send. Beside the passage it is the
 * content of a popover (`reply-layer.tsx`); on a phone it takes the
 * composer's place and quotes the passage (`ReplyDock`).
 */

export interface ReplyEditorProps {
  value: string;
  /** Not added to the message yet. */
  fresh: boolean;
  onValueChange: (value: string) => void;
  onAdd: () => void;
  onDelete: () => void;
  onSend: () => void;
  /** Nothing can be sent now (offline). */
  sendBlocked?: boolean;
  onFocus?: () => void;
  fieldRef?: RefObject<HTMLTextAreaElement | null>;
  /** Larger targets, for the docked editor. */
  touch?: boolean;
}

export function ReplyEditor({
  value,
  fresh,
  onValueChange,
  onAdd,
  onDelete,
  onSend,
  sendBlocked = false,
  onFocus,
  fieldRef,
  touch = false,
}: ReplyEditorProps) {
  const t = useTranslations("chat.reply");
  const empty = value.trim().length === 0;
  const size = touch ? "icon" : "icon-sm";
  const label = fresh ? t("add") : t("delete");
  return (
    <div className="flex items-end gap-1">
      <textarea
        ref={fieldRef}
        rows={1}
        dir="auto"
        value={value}
        aria-label={t("field")}
        placeholder={t("field")}
        className={cn(
          "field-sizing-content max-h-32 min-w-0 flex-1 resize-none scrollbar-thin overflow-y-auto bg-transparent px-2.5 text-base leading-5 text-foreground outline-none placeholder:text-field-placeholder sm:text-sm sm:leading-5",
          touch ? "py-2.5" : "py-1.5",
        )}
        onFocus={onFocus}
        onChange={(event) => onValueChange(event.currentTarget.value)}
        onKeyDown={(event) =>
          onEnter(event, {
            dictating: false,
            onValueChange,
            submit: () => {
              if (!(empty || sendBlocked)) {
                onSend();
              }
            },
          })
        }
      />
      <Tooltip>
        <TooltipTrigger
          render={
            <Button
              variant="ghost"
              size={size}
              aria-label={label}
              disabled={fresh && empty}
              className="text-muted-foreground hover:text-foreground"
              onClick={fresh ? onAdd : onDelete}
            />
          }
        >
          {fresh ? <PlusIcon /> : <Trash2Icon />}
        </TooltipTrigger>
        <TooltipContent>{label}</TooltipContent>
      </Tooltip>
      <Button
        size={size}
        aria-label={t("send")}
        disabled={empty || sendBlocked}
        onClick={onSend}
      >
        <ArrowUpIcon />
      </Button>
    </div>
  );
}

/** The editor in the composer's place, with the passage it is about. */
export function ReplyDock({
  quote,
  onClose,
  ...editor
}: Omit<ReplyEditorProps, "touch" | "fieldRef"> & {
  quote: string;
  onClose: () => void;
}) {
  const t = useTranslations("chat.reply");
  const fieldRef = useRef<HTMLTextAreaElement>(null);
  useEffect(() => {
    fieldRef.current?.focus();
  }, []);
  return (
    <section
      data-slot="reply-dock"
      aria-label={t("field")}
      className="flex flex-col gap-1 rounded-3xl bg-field p-2 shadow-surface"
      onKeyDown={(event) => {
        if (event.key === "Escape" && !event.nativeEvent.isComposing) {
          event.preventDefault();
          onClose();
        }
      }}
    >
      <div className="flex items-start gap-1 ps-2.5">
        <p
          dir="auto"
          className="my-1.5 line-clamp-2 min-w-0 flex-1 border-s-2 border-separator-tertiary ps-2.5 text-sm leading-5 wrap-anywhere text-muted-foreground"
        >
          {quote}
        </p>
        <Button
          variant="ghost"
          size="icon-sm"
          aria-label={t("close")}
          className="text-muted-foreground"
          onClick={onClose}
        >
          <XIcon />
        </Button>
      </div>
      <ReplyEditor {...editor} fieldRef={fieldRef} touch />
    </section>
  );
}

/**
 * The composer's place: while a reply is written docked, its editor. The
 * composer stays mounted behind it with what it holds.
 */
export function ReplyDockSlot({
  replies,
  onSend,
  sendBlocked,
  children,
}: {
  replies: Replies;
  onSend: () => void;
  sendBlocked?: boolean;
  children: ReactNode;
}) {
  const docked = replies.editing?.docked ? replies.editing : null;
  return (
    <>
      {docked ? (
        <ReplyDock
          key={docked.id}
          quote={docked.quote}
          value={docked.text}
          fresh={docked.fresh}
          onValueChange={replies.write}
          onAdd={() => replies.close({ keep: true })}
          onDelete={() => replies.remove(docked.id)}
          onSend={onSend}
          onClose={() => replies.close({ keep: false })}
          sendBlocked={sendBlocked}
        />
      ) : null}
      {/* Not `display: none`: the field still measures its text. */}
      <div className={docked ? "invisible h-0 overflow-hidden" : undefined}>
        {children}
      </div>
    </>
  );
}
