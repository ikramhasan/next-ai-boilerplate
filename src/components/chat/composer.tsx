"use client";

import { cn } from "cn";
import { PencilIcon, RotateCcwIcon, Trash2Icon, XIcon } from "lucide-react";
import {
  type KeyboardEvent,
  type ReactNode,
  type RefObject,
  useRef,
} from "react";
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
import { SpeechInput, SpeechInputField } from "@/components/ui/speech-input";
import { Spinner } from "@/components/ui/spinner";
import type { Effort, ModelId } from "@/lib/ai/models";
import {
  isConvertedUpload,
  UPLOAD_ACCEPT,
  uploadTypeLabel,
} from "@/lib/attachments/file-types";
import type { ConnectionState } from "@/lib/chat-ui/chat-session";
import type { DictationClient } from "@/lib/dictation/client";
import {
  DictationAlertBlock,
  DictationButton,
  DictationMirror,
  DictationToolbarStart,
} from "./composer-dictation";
import { ModelPicker } from "./model-picker";
import {
  type Dictation,
  type DictationPreview,
  useDictation,
} from "./use-dictation";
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
 *
 * With `dictation` (the server said it is on), a microphone sits before
 * Send: words appear in the field as they are spoken (`use-dictation.ts`,
 * `composer-dictation.tsx`). Send or Enter while dictating finishes it,
 * then sends; Escape or Cancel puts the message back as it was.
 */

export interface ComposerDictation {
  client: DictationClient;
  /** A session ended: refresh the credit meter. */
  onSessionEnd?: () => void;
  /** Stands in for the microphone (stories). */
  getStream?: () => Promise<MediaStream>;
  /** Shows a state without a microphone (stories). */
  preview?: DictationPreview;
}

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
  /** Live dictation; absent when the server has it off (no microphone). */
  dictation?: ComposerDictation;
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

/** Enter sends; Shift+Enter (and Return on a touch keyboard) adds a line. */
function onEnter(
  event: KeyboardEvent<HTMLTextAreaElement>,
  {
    dictating,
    onValueChange,
    submit,
  }: {
    dictating: boolean;
    onValueChange: (value: string) => void;
    submit: () => void;
  },
) {
  if (event.key !== "Enter" || event.shiftKey) {
    return;
  }
  // On touch keyboards Return makes a new line; the send button sends.
  if (window.matchMedia("(pointer: coarse)").matches) {
    event.preventDefault();
    if (!dictating) {
      insertNewline(event.currentTarget, onValueChange);
    }
    return;
  }
  // Safari fires the Enter that ends an IME composition after
  // compositionend, as keyCode 229: not a send.
  if (event.nativeEvent.isComposing || event.keyCode === 229) {
    event.preventDefault();
    return;
  }
  event.preventDefault();
  submit();
}

/** With dictation, its `SpeechInput` and any refusal above the shell. */
function DictationFrame({
  speech,
  disabled,
  children,
}: {
  speech: Dictation | null;
  disabled: boolean;
  children: ReactNode;
}) {
  if (!speech) {
    return children;
  }
  return (
    <SpeechInput
      variant="composer"
      disabled={disabled}
      {...speech.speechInputProps}
    >
      {speech.alert ? (
        <DictationAlertBlock
          alert={speech.alert}
          onDismiss={speech.dismissAlert}
        />
      ) : null}
      {children}
    </SpeechInput>
  );
}

/** The shell; with dictation, its field and toolbar start take part. */
function ComposerShell({
  speech,
  fieldRef,
  attachments,
  textarea,
  toolbarStart,
  toolbarEnd,
}: {
  speech: Dictation | null;
  fieldRef?: RefObject<HTMLDivElement | null>;
  attachments: ReactNode;
  textarea: ReactNode;
  toolbarStart: ReactNode;
  toolbarEnd: ReactNode;
}) {
  if (!speech) {
    return (
      <PromptInputShell className="shadow-surface">
        <PromptInputContent>
          {attachments}
          {textarea}
        </PromptInputContent>
        <PromptInputToolbar>
          <PromptInputToolbarStart>{toolbarStart}</PromptInputToolbarStart>
          <PromptInputToolbarEnd>{toolbarEnd}</PromptInputToolbarEnd>
        </PromptInputToolbar>
      </PromptInputShell>
    );
  }
  return (
    <PromptInputShell className="shadow-surface">
      <SpeechInputField render={<PromptInputContent />}>
        {attachments}
        {/* The field and, while dictating, its mirror in one grid cell. */}
        <div ref={fieldRef} className="grid *:[grid-area:1/1]">
          {textarea}
          <DictationMirror store={speech.store} placeholder="Listening…" />
        </div>
      </SpeechInputField>
      <PromptInputToolbar>
        <DictationToolbarStart>{toolbarStart}</DictationToolbarStart>
        <PromptInputToolbarEnd>{toolbarEnd}</PromptInputToolbarEnd>
      </PromptInputToolbar>
    </PromptInputShell>
  );
}

/**
 * The send button's state. While running it stops (or queues what's
 * typed); only "stopping" with nothing typed disables it. While dictating
 * it finishes the dictation and sends.
 */
function sendState(state: {
  dictating: boolean;
  running: boolean;
  stopping: boolean;
  hasContent: boolean;
  uploading: boolean;
  canSubmit: boolean;
  disabled: boolean;
}): { label: string; disabled: boolean | undefined } {
  if (state.dictating) {
    return {
      label: "Send message",
      disabled: state.disabled || state.uploading,
    };
  }
  return {
    label: sendLabel(state.running, state.hasContent, state.stopping),
    disabled: state.running
      ? runningSendDisabled(state.stopping, state.hasContent, state.uploading)
      : !state.canSubmit,
  };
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
  return props.dictation ? (
    <DictatingComposer {...props} dictation={props.dictation} />
  ) : (
    <ComposerBody {...props} speech={null} />
  );
}

function DictatingComposer(
  props: ComposerProps & { dictation: ComposerDictation },
) {
  const fieldRef = useRef<HTMLDivElement>(null);
  const speech = useDictation({
    value: props.value,
    onValueChange: props.onValueChange,
    onSubmit: props.onSubmit,
    fieldRef,
    client: props.dictation.client,
    onSessionEnd: props.dictation.onSessionEnd,
    getStream: props.dictation.getStream,
    preview: props.dictation.preview,
  });
  return <ComposerBody {...props} speech={speech} fieldRef={fieldRef} />;
}

function ComposerBody(
  props: ComposerProps & {
    speech: Dictation | null;
    fieldRef?: RefObject<HTMLDivElement | null>;
  },
) {
  const { speech } = props;
  const dictating = speech?.live ?? false;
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
  const sendButton = sendState({
    dictating,
    running,
    stopping,
    hasContent,
    uploading,
    canSubmit,
    disabled,
  });

  function submit() {
    // While dictating, Send and Enter finish it, then send what was said.
    if (speech?.finishThenSend()) {
      return;
    }
    if (canSubmit) {
      props.onSubmit();
    }
  }

  const placeholder = props.placeholder ?? "Ask anything";
  const textarea = (
    <PromptInputTextarea
      placeholder={placeholder}
      aria-label="Message"
      dir="auto"
      // While dictating the words arrive in the mirror above it; the field
      // keeps focus (Enter sends, Escape cancels) but takes no typing.
      readOnly={dictating}
      className={cn(dictating && "opacity-0")}
      onKeyDown={(event) =>
        onEnter(event, {
          dictating,
          onValueChange: props.onValueChange,
          submit,
        })
      }
    />
  );
  const toolbarStart = (
    <>
      <PromptInputAttach tooltip="Attach images, documents or spreadsheets" />
      <ModelPicker
        model={props.model}
        effort={props.effort}
        onChange={props.onModelChange}
      />
    </>
  );
  const attachmentCards = (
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
  );
  const send = (
    <PromptInputSend
      aria-label={sendButton.label}
      disabled={sendButton.disabled}
    />
  );

  const shell = (
    <ComposerShell
      speech={speech}
      fieldRef={props.fieldRef}
      attachments={attachmentCards}
      textarea={textarea}
      toolbarStart={toolbarStart}
      toolbarEnd={
        <>
          {props.context ? <ContextMeter {...props.context} /> : null}
          {speech ? <DictationButton disabled={disabled} /> : null}
          {send}
        </>
      }
    />
  );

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
        <DictationFrame speech={speech} disabled={disabled}>
          {shell}
        </DictationFrame>
        {props.footer ? (
          <PromptInputFooter>{props.footer}</PromptInputFooter>
        ) : null}
      </PromptInput>
    </div>
  );
}
