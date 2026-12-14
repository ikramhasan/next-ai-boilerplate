"use client";

import { cn } from "cn";
import { PencilIcon, RotateCcwIcon, Trash2Icon, XIcon } from "lucide-react";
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
import { fileKindOf, formatFileSize } from "@/components/ui/message-attachment";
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
import {
  isConvertedUpload,
  UPLOAD_ACCEPT,
  uploadTypeLabel,
} from "@/lib/attachments/file-types";
import type { ConnectionState } from "@/lib/chat-ui/chat-session";
import { ModelPicker } from "./model-picker";
import { type DraftAttachment, isInFlight } from "./use-draft-attachments";

/*
 * The composer: PromptInput with attachment cards (progress, then
 * "Converting…" while the server works on a sent file, failure with the
 * reason and retry, removal or cancel), the queue of messages typed while an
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

function plural(count: number, noun: string) {
  return `${count} ${noun}${count === 1 ? "" : "s"}`;
}

/** The card's detail line, and its full text when the line may truncate. */
function attachmentDetail(item: DraftAttachment): {
  text: string;
  title?: string;
  tone?: "warning";
} {
  const file = {
    name: item.name,
    type: item.uploaded?.mediaType ?? item.mediaType,
  };
  switch (item.state) {
    case "uploading":
      return { text: `Uploading… ${Math.round(item.progress * 100)}%` };
    case "processing":
      return {
        text: isConvertedUpload(file) ? "Converting…" : "Processing…",
      };
    case "error": {
      const text = item.error ?? "Upload failed";
      return { text, title: text };
    }
    default: {
      const pages = item.uploaded?.pages;
      // The size of the file the user picked (and gets back), not of what
      // the model reads.
      const facts = [
        uploadTypeLabel(file),
        pages ? plural(pages, "page") : null,
        formatFileSize(item.size),
      ]
        .filter(Boolean)
        .join(" · ");
      if (item.uploaded?.truncated) {
        return {
          text: "Only the first part is read",
          title: `${facts}. Too long to read in full: only the first part is read. You can still send it.`,
          tone: "warning",
        };
      }
      return { text: facts, title: facts };
    }
  }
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
  const detail = attachmentDetail(item);
  const kind = fileKindOf(
    item.uploaded?.mediaType ?? item.mediaType,
    item.name,
  );
  const KindIcon = kind.icon;
  return (
    <Attachment
      size="sm"
      state={item.state}
      className="w-68 max-w-full"
      data-attachment={item.name}
    >
      <AttachmentMedia
        variant={item.previewUrl ? "image" : "icon"}
        tone={item.state === "error" ? "danger" : kind.tone}
      >
        {item.previewUrl ? (
          // The user's own file, from a local object URL.
          <span
            aria-hidden="true"
            className="size-full bg-cover bg-center"
            style={{ backgroundImage: `url("${item.previewUrl}")` }}
          />
        ) : null}
        {!(item.previewUrl || isInFlight(item)) ? <KindIcon /> : null}
        {/* Over a picture, or in place of the type icon. */}
        {isInFlight(item) ? (
          <Spinner size="sm" color={item.previewUrl ? undefined : "current"} />
        ) : null}
      </AttachmentMedia>
      <AttachmentContent>
        <AttachmentTitle title={item.name}>{item.name}</AttachmentTitle>
        <AttachmentDescription
          title={detail.title}
          className={cn(
            detail.tone === "warning" && "text-warning-soft-foreground",
            // A reason says what to do next ("Save it as .docx first"): let
            // it wrap instead of cutting it off where a phone has no tooltip.
            item.state === "error" &&
              "line-clamp-3 text-pretty whitespace-normal",
          )}
        >
          {detail.text}
        </AttachmentDescription>
      </AttachmentContent>
      <AttachmentActions>
        {item.state === "error" && !item.rejected ? (
          <AttachmentAction aria-label={`Retry ${item.name}`} onClick={onRetry}>
            <RotateCcwIcon />
          </AttachmentAction>
        ) : null}
        <AttachmentAction
          aria-label={
            isInFlight(item) ? `Cancel ${item.name}` : `Remove ${item.name}`
          }
          onClick={onRemove}
        >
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
  const uploading = attachments.some(isInFlight);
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
        accept={UPLOAD_ACCEPT}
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
              <PromptInputAttach tooltip="Attach images, documents or spreadsheets" />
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
