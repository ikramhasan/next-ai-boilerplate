"use client";

import { PencilIcon } from "lucide-react";
import { useTranslations } from "next-intl";
import { useState } from "react";
import { BranchNavigator } from "@/components/ui/branch-navigator";
import { Button } from "@/components/ui/button";
import {
  ChatMessageAction,
  ChatMessageActions,
  ChatMessageCopyAction,
} from "@/components/ui/chat-message-actions";
import { MessageFooter } from "@/components/ui/message";
import type { BranchInfo } from "./chat-message";
import { type RenderableMessage, textOf, UserMessage } from "./message-body";

/*
 * A user message with its footer: the versions ("‹ 1/2 ›", once the message
 * was edited), copy, and edit. Editing turns the bubble into a field in
 * place; sending makes a new version of the message (a sibling on the
 * server) and answers it, and the old version with its answers stays one
 * click away. Files stay as they were: only the text changes.
 *
 * Presentational: `onEdit` does the sending. Without it (an admin's
 * read-only view) there is no edit button; without a branch, no versions.
 */

export interface UserTurnProps {
  message: RenderableMessage;
  branch?: BranchInfo;
  /** Send the edited text as a new version of this message. */
  onEdit?: (text: string) => void;
  /** Another request runs: editing waits. */
  busy?: boolean;
  /** Start in the editor (stories). */
  defaultEditing?: boolean;
}

function focusAtEnd(node: HTMLTextAreaElement | null) {
  if (node && document.activeElement !== node) {
    node.focus();
    node.setSelectionRange(node.value.length, node.value.length);
  }
}

function MessageEditor({
  initial,
  canBeEmpty,
  busy,
  onCancel,
  onSend,
}: {
  initial: string;
  /** The message has files, so it may go without text. */
  canBeEmpty: boolean;
  busy?: boolean;
  onCancel: () => void;
  onSend: (text: string) => void;
}) {
  const t = useTranslations("chat.message");
  const tc = useTranslations("common.actions");
  const [draft, setDraft] = useState(initial);
  const text = draft.trim();
  const sendable =
    !busy && text !== initial.trim() && (text !== "" || canBeEmpty);
  const send = () => {
    if (sendable) {
      onSend(text);
    }
  };
  return (
    <div
      data-slot="user-message-editor"
      className="flex w-full max-w-[min(100%,36rem)] flex-col gap-2 rounded-2xl bg-field p-2 shadow-surface focus-within:focus-field-ring"
    >
      <textarea
        ref={focusAtEnd}
        aria-label={t("editLabel")}
        value={draft}
        rows={1}
        className="field-sizing-content max-h-[50dvh] min-h-10 w-full resize-none bg-transparent px-2 py-1.5 text-base leading-relaxed text-field-foreground outline-none sm:text-sm"
        onChange={(event) => setDraft(event.target.value)}
        onKeyDown={(event) => {
          if (event.nativeEvent.isComposing) {
            return;
          }
          if (event.key === "Enter" && !event.shiftKey) {
            event.preventDefault();
            send();
          } else if (event.key === "Escape") {
            event.preventDefault();
            onCancel();
          }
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

export function UserTurn({
  message,
  branch,
  onEdit,
  busy,
  defaultEditing = false,
}: UserTurnProps) {
  const t = useTranslations("chat.message");
  const [editing, setEditing] = useState(
    defaultEditing && onEdit !== undefined,
  );
  const text = textOf(message);
  const hasFiles = message.parts.some((part) => part.type === "file");
  const editor =
    editing && onEdit ? (
      <MessageEditor
        initial={text}
        canBeEmpty={hasFiles}
        busy={busy}
        onCancel={() => setEditing(false)}
        onSend={(next) => {
          setEditing(false);
          onEdit(next);
        }}
      />
    ) : undefined;
  const footer =
    branch || text || onEdit ? (
      <MessageFooter className="min-h-8">
        <ChatMessageActions>
          {/* Quiet on a pointer device until the message is hovered or
              focused; the versions stay in view. */}
          <span className="flex transition-opacity duration-150 motion-reduce:transition-none pointer-fine:opacity-0 pointer-fine:group-focus-within/message:opacity-100 pointer-fine:group-hover/message:opacity-100">
            {text ? <ChatMessageCopyAction value={text} /> : null}
            {onEdit ? (
              <ChatMessageAction
                aria-label={t("edit")}
                disabled={busy}
                onClick={() => setEditing(true)}
              >
                <PencilIcon />
              </ChatMessageAction>
            ) : null}
          </span>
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
        </ChatMessageActions>
      </MessageFooter>
    ) : null;
  return <UserMessage message={message} editor={editor} footer={footer} />;
}
