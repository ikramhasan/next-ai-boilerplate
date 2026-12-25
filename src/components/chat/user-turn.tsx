"use client";

import { PencilIcon } from "lucide-react";
import { useTranslations } from "next-intl";
import { useRef, useState } from "react";
import { BranchNavigator } from "@/components/ui/branch-navigator";
import { Button } from "@/components/ui/button";
import { ChatMessageAction } from "@/components/ui/chat-message-actions";
import type { RefusedEdit } from "@/lib/chat-ui/chat-session";
import type { RequestErrorInfo } from "@/lib/chat-ui/errors";
import { type BranchInfo, TurnError } from "./chat-message";
import { onEnter } from "./enter-key";
import { type RenderableMessage, textOf, UserMessage } from "./message-body";

/*
 * A user message in a chat with versions: the shared bubble
 * (`UserMessage`) with edit and "‹ 1/2 ›" after its copy button. Editing
 * turns the bubble into a field in place; sending makes a new version of
 * the message and answers it, and the old version with its answers stays
 * one click away. Files stay as they were: only the text changes.
 *
 * Presentational: `onEdit` does the sending. Without it (an admin's
 * read-only view) there is no edit button.
 */

/** An edit the server refused, and why. */
export interface EditRefusal {
  edit: RefusedEdit;
  error: RequestErrorInfo | null;
}

export interface UserTurnProps {
  message: RenderableMessage;
  branch?: BranchInfo;
  /** Send the edited text as a new version of this message. */
  onEdit?: (text: string) => void;
  /** Editing waits (an answer is coming, offline). */
  blocked?: boolean;
  /** An edit the server refused: the editor opens with it. */
  refusal?: EditRefusal | null;
  onCancel?: () => void;
  /** Start in the editor (stories). */
  defaultEditing?: boolean;
}

/** Stable, so React calls it once per field, not on every keystroke. */
function focusAtEnd(field: HTMLTextAreaElement | null) {
  if (field) {
    field.focus();
    field.setSelectionRange(field.value.length, field.value.length);
  }
}

function MessageEditor({
  original,
  initial,
  canBeEmpty,
  blocked,
  onCancel,
  onSend,
}: {
  /** The message's text: sending it unchanged is off. */
  original: string;
  initial: string;
  /** The message has files, so it may go without text. */
  canBeEmpty: boolean;
  blocked: boolean;
  onCancel: () => void;
  onSend: (text: string) => void;
}) {
  const t = useTranslations("chat.message");
  const tc = useTranslations("common.actions");
  const [draft, setDraft] = useState(initial);
  const text = draft.trim();
  const sendable =
    !blocked && text !== original.trim() && (text !== "" || canBeEmpty);
  const send = () => {
    if (sendable) {
      onSend(text);
    }
  };
  return (
    <div
      data-slot="user-message-editor"
      className="flex w-full max-w-[36rem] flex-col gap-2 rounded-2xl bg-field p-2 shadow-surface focus-within:focus-field-ring"
    >
      <textarea
        ref={focusAtEnd}
        aria-label={t("editLabel")}
        dir="auto"
        value={draft}
        rows={1}
        className="field-sizing-content max-h-[50dvh] min-h-10 w-full resize-none scrollbar-thin overflow-y-auto bg-transparent px-2 py-1.5 text-base leading-relaxed text-field-foreground outline-none"
        onChange={(event) => setDraft(event.target.value)}
        onKeyDown={(event) => {
          if (event.key === "Escape" && !event.nativeEvent.isComposing) {
            event.preventDefault();
            onCancel();
            return;
          }
          onEnter(event, {
            dictating: false,
            onValueChange: setDraft,
            submit: send,
          });
        }}
      />
      <div className="flex justify-end gap-2">
        <Button variant="ghost" size="sm" onClick={onCancel}>
          {tc("cancel")}
        </Button>
        <Button size="sm" disabled={!sendable} onClick={send}>
          {t("editSend")}
        </Button>
      </div>
    </div>
  );
}

/** Edit and the versions, after the message's own copy button. */
function UserTurnActions({
  branch,
  blocked,
  onEdit,
  pencilRef,
}: {
  branch?: BranchInfo;
  blocked: boolean;
  onEdit?: () => void;
  pencilRef: (button: HTMLElement | null) => void;
}) {
  const t = useTranslations("chat.message");
  return (
    <>
      {onEdit ? (
        <ChatMessageAction
          ref={pencilRef}
          aria-label={t("edit")}
          disabled={blocked}
          onClick={onEdit}
        >
          <PencilIcon />
        </ChatMessageAction>
      ) : null}
      {branch ? (
        <BranchNavigator
          index={branch.index}
          count={branch.count}
          onIndexChange={branch.onIndexChange}
          label={t("versions")}
          aria-busy={branch.pending || undefined}
          className={branch.pending ? "opacity-60" : undefined}
        />
      ) : null}
    </>
  );
}

export function UserTurn({
  message,
  branch,
  onEdit,
  blocked = false,
  refusal = null,
  onCancel,
  defaultEditing = false,
}: UserTurnProps) {
  const [opened, setOpened] = useState(defaultEditing);
  // Closing the editor without sending gives focus back to the pencil.
  const returning = useRef(false);

  if (!(onEdit && (opened || refusal))) {
    return (
      <UserMessage
        message={message}
        actions={
          onEdit || branch ? (
            <UserTurnActions
              branch={branch}
              blocked={blocked}
              onEdit={onEdit ? () => setOpened(true) : undefined}
              pencilRef={(button) => {
                if (button && returning.current) {
                  returning.current = false;
                  button.focus();
                }
              }}
            />
          ) : undefined
        }
      />
    );
  }
  const text = textOf(message);
  return (
    <UserMessage
      message={message}
      editor={
        <>
          <MessageEditor
            original={text}
            initial={refusal?.edit.text ?? text}
            canBeEmpty={message.parts.some((part) => part.type === "file")}
            blocked={blocked}
            onCancel={() => {
              returning.current = true;
              setOpened(false);
              onCancel?.();
            }}
            onSend={(next) => {
              setOpened(false);
              onEdit(next);
            }}
          />
          {refusal?.error ? (
            <div className="w-full max-w-[36rem]">
              <TurnError error={refusal.error} />
            </div>
          ) : null}
        </>
      }
    />
  );
}
