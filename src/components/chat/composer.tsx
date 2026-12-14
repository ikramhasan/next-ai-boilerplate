"use client";

import {
  FileTextIcon,
  PencilIcon,
  RotateCcwIcon,
  Trash2Icon,
  XIcon,
} from "lucide-react";
import type { ReactNode, RefObject } from "react";
import {
  Attachment,
  AttachmentAction,
  AttachmentActions,
  AttachmentContent,
  AttachmentDescription,
  AttachmentMedia,
  AttachmentTitle,
} from "@/components/ui/attachment";
import {
  ConnectionStatus,
  ConnectionStatusAction,
} from "@/components/ui/connection-status";
import { ContextMeter } from "@/components/ui/context-meter";
import { formatFileSize } from "@/components/ui/message-attachment";
import {
  PromptInput,
  PromptInputAttach,
  PromptInputAttachments,
  PromptInputContent,
  PromptInputFooter,
  PromptInputQueue,
  PromptInputQueueItem,
  PromptInputQueueItemAction,
  PromptInputQueueItemActions,
  PromptInputQueueItemBody,
  PromptInputQueueItemContent,
  PromptInputQueueItemIcon,
  PromptInputQueueItemRemove,
  PromptInputQueueList,
  PromptInputSend,
  PromptInputShell,
  type PromptInputStatus,
  PromptInputTextarea,
  PromptInputToolbar,
  PromptInputToolbarEnd,
  PromptInputToolbarStart,
} from "@/components/ui/prompt-input";
import { Spinner } from "@/components/ui/spinner";
import type { Effort, ModelId } from "@/lib/ai/models";
import type { ConnectionState } from "@/lib/chat-ui/chat-session";
import { ACCEPT_ATTRIBUTE } from "@/lib/chat-ui/uploads";
import { ModelPicker } from "./model-picker";
import type { DraftAttachment } from "./use-draft-attachments";

/*
 * The composer: PromptInput with attachment cards (progress, failure with
 * the reason and retry, removal), the queue of messages typed while an
 * answer streams, the model and effort picker, the context meter, send and
 * stop, and the connection pill floating above it.
 *
 * Enter sends and Shift+Enter adds a line; nothing is sent while an input
 * method is composing (CJK, accents), including Safari's late keydown.
 * Presentational: the chat screen owns the state.
 */

export interface QueuedPrompt {
  id: string;
  text: string;
  files: number;
}

export type ComposerContext =
  | { used: number; limit: number }
  | { percent: number };

export interface ComposerProps {
  value: string;
  onValueChange: (value: string) => void;
  onSubmit: () => void;
  onStop: () => void;
  /** `useChat`'s status. */
  status: PromptInputStatus;
  /** The stop route was called; the answer is winding down. */
  stopping?: boolean;
  attachments: readonly DraftAttachment[];
  onAddFiles: (files: File[]) => void;
  onRemoveAttachment: (localId: string) => void;
  onRetryAttachment: (localId: string) => void;
  queue: readonly QueuedPrompt[];
  onRemoveQueued: (id: string) => void;
  onEditQueued: (id: string) => void;
  model: ModelId;
  effort: Effort;
  onModelChange: (next: { model: ModelId; effort: Effort }) => void;
  /**
   * How full the context window is: token figures for an admin, a whole
   * percentage for everyone else (`ContextMeter`'s two modes).
   */
  context?: ComposerContext;
  connection: ConnectionState;
  onReconnect?: () => void;
  /** The composer's root, for focusing its field from outside. */
  rootRef?: RefObject<HTMLDivElement | null>;
  placeholder?: string;
  disabled?: boolean;
  footer?: ReactNode;
}

function AttachmentCard({
  item,
  onRemove,
  onRetry,
}: {
  item: DraftAttachment;
  onRemove: () => void;
  onRetry: () => void;
}) {
  let detail: string;
  if (item.state === "uploading") {
    detail = `Uploading… ${Math.round(item.progress * 100)}%`;
  } else if (item.state === "error") {
    detail = item.error ?? "Upload failed";
  } else {
    detail = `${item.mediaType === "application/pdf" ? "PDF" : "Image"} · ${formatFileSize(item.size)}`;
  }
  return (
    <Attachment
      size="sm"
      state={item.state}
      className="max-w-60"
      data-attachment={item.name}
    >
      <AttachmentMedia
        variant={item.previewUrl ? "image" : "icon"}
        tone={item.state === "error" ? "danger" : "primary"}
      >
        {item.previewUrl ? (
          // The user's own file, from a local object URL.
          <span
            aria-hidden="true"
            className="size-full bg-cover bg-center"
            style={{ backgroundImage: `url("${item.previewUrl}")` }}
          />
        ) : (
          <FileTextIcon />
        )}
        {item.state === "uploading" ? <Spinner size="sm" /> : null}
      </AttachmentMedia>
      <AttachmentContent>
        <AttachmentTitle>{item.name}</AttachmentTitle>
        <AttachmentDescription
          title={item.state === "error" ? detail : undefined}
          className="tabular-nums"
        >
          {detail}
        </AttachmentDescription>
      </AttachmentContent>
      <AttachmentActions>
        {item.state === "error" && !item.rejected ? (
          <AttachmentAction aria-label={`Retry ${item.name}`} onClick={onRetry}>
            <RotateCcwIcon />
          </AttachmentAction>
        ) : null}
        <AttachmentAction aria-label={`Remove ${item.name}`} onClick={onRemove}>
          <XIcon />
        </AttachmentAction>
      </AttachmentActions>
    </Attachment>
  );
}

function Queue({
  queue,
  onRemove,
  onEdit,
}: {
  queue: readonly QueuedPrompt[];
  onRemove: (id: string) => void;
  onEdit: (id: string) => void;
}) {
  return (
    <PromptInputQueue aria-label="Queued messages" actionsVisibility="hover">
      <PromptInputQueueList>
        {queue.map((item) => (
          <PromptInputQueueItem key={item.id}>
            <PromptInputQueueItemBody className="ps-1">
              <PromptInputQueueItemIcon />
              <PromptInputQueueItemContent>
                {item.text ||
                  `${item.files} attachment${item.files === 1 ? "" : "s"}`}
              </PromptInputQueueItemContent>
            </PromptInputQueueItemBody>
            <PromptInputQueueItemActions>
              <PromptInputQueueItemAction
                aria-label="Edit queued message"
                onClick={() => onEdit(item.id)}
              >
                <PencilIcon />
              </PromptInputQueueItemAction>
              <PromptInputQueueItemRemove onClick={() => onRemove(item.id)}>
                <Trash2Icon />
              </PromptInputQueueItemRemove>
            </PromptInputQueueItemActions>
          </PromptInputQueueItem>
        ))}
      </PromptInputQueueList>
    </PromptInputQueue>
  );
}

/** What Shift+Enter does, for Return on a touch keyboard. */
function insertNewline(
  field: HTMLTextAreaElement,
  onValueChange: (value: string) => void,
) {
  const { selectionStart, selectionEnd, value } = field;
  const next = `${value.slice(0, selectionStart)}\n${value.slice(selectionEnd)}`;
  onValueChange(next);
  requestAnimationFrame(() => {
    field.selectionStart = selectionStart + 1;
    field.selectionEnd = selectionStart + 1;
  });
}

/** While running the button stops or queues; undefined lets it decide. */
function runningSendDisabled(
  stopping: boolean,
  hasContent: boolean,
  uploading: boolean,
): true | undefined {
  return (stopping && !hasContent) || (hasContent && uploading)
    ? true
    : undefined;
}

function sendLabel(running: boolean, hasContent: boolean, stopping: boolean) {
  if (running && hasContent) {
    return "Queue message";
  }
  if (running) {
    return stopping ? "Stopping…" : "Stop";
  }
  return "Send message";
}

export function Composer(props: ComposerProps) {
  const {
    value,
    status,
    attachments,
    stopping = false,
    connection,
    disabled = false,
  } = props;
  const running = status === "submitted" || status === "streaming";
  const uploading = attachments.some((item) => item.state === "uploading");
  const ready = attachments.some((item) => item.state === "done");
  const hasContent = value.trim().length > 0 || ready;
  const canSubmit = hasContent && !uploading && !disabled;
  const sendDisabledWhileRunning = runningSendDisabled(
    stopping,
    hasContent,
    uploading,
  );

  function submit() {
    if (canSubmit) {
      props.onSubmit();
    }
  }

  return (
    <div ref={props.rootRef} className="relative">
      <ConnectionStatus
        status={connection.status}
        attempt={
          connection.status === "reconnecting" ? connection.attempt : undefined
        }
      >
        {connection.status === "offline" && props.onReconnect ? (
          <ConnectionStatusAction onClick={props.onReconnect} />
        ) : null}
      </ConnectionStatus>
      <PromptInput
        value={value}
        onValueChange={props.onValueChange}
        onSubmit={submit}
        onStop={props.onStop}
        status={status === "error" ? "ready" : status}
        lockInputOnRun={false}
        allowSubmitWhileRunning
        disabled={disabled}
        onFilesAdded={props.onAddFiles}
        accept={ACCEPT_ATTRIBUTE}
        maxHeight="min(240px, 30dvh)"
      >
        {props.queue.length > 0 ? (
          <Queue
            queue={props.queue}
            onRemove={props.onRemoveQueued}
            onEdit={props.onEditQueued}
          />
        ) : null}
        <PromptInputShell className="shadow-surface">
          <PromptInputContent>
            <PromptInputAttachments aria-label="Attachments">
              {attachments.map((item) => (
                <AttachmentCard
                  key={item.localId}
                  item={item}
                  onRemove={() => props.onRemoveAttachment(item.localId)}
                  onRetry={() => props.onRetryAttachment(item.localId)}
                />
              ))}
            </PromptInputAttachments>
            <PromptInputTextarea
              placeholder={props.placeholder ?? "Ask anything"}
              aria-label="Message"
              onKeyDown={(event) => {
                if (event.key !== "Enter" || event.shiftKey) {
                  return;
                }
                // On touch keyboards Return makes a new line; the send
                // button sends.
                if (window.matchMedia("(pointer: coarse)").matches) {
                  event.preventDefault();
                  insertNewline(event.currentTarget, props.onValueChange);
                  return;
                }
                // Safari fires the Enter that ends an IME composition
                // after compositionend, as keyCode 229: not a send.
                if (event.nativeEvent.isComposing || event.keyCode === 229) {
                  event.preventDefault();
                  return;
                }
                event.preventDefault();
                submit();
              }}
            />
          </PromptInputContent>
          <PromptInputToolbar>
            <PromptInputToolbarStart>
              <PromptInputAttach tooltip="Attach images or PDFs" />
              <ModelPicker
                model={props.model}
                effort={props.effort}
                onChange={props.onModelChange}
              />
            </PromptInputToolbarStart>
            <PromptInputToolbarEnd>
              {props.context ? <ContextMeter {...props.context} /> : null}
              <PromptInputSend
                aria-label={sendLabel(running, hasContent, stopping)}
                // While running the button stops (or queues what's typed);
                // only "stopping" with nothing typed disables it.
                disabled={running ? sendDisabledWhileRunning : !canSubmit}
              />
            </PromptInputToolbarEnd>
          </PromptInputToolbar>
        </PromptInputShell>
        {props.footer ? (
          <PromptInputFooter>{props.footer}</PromptInputFooter>
        ) : null}
      </PromptInput>
    </div>
  );
}
