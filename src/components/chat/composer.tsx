"use client";

import { cn } from "cn";
import {
  PencilIcon,
  RotateCcwIcon,
  TextCursorInputIcon,
  Trash2Icon,
  XIcon,
} from "lucide-react";
import { useLocale, useTranslations } from "next-intl";
import {
  type ReactNode,
  type RefObject,
  useEffect,
  useEffectEvent,
  useRef,
} from "react";
import { useDictationMicrophone } from "@/components/dictation/use-dictation-microphone";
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
import type { MicSelectorDevice } from "@/components/ui/mic-selector";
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
import {
  Tooltip,
  TooltipContent,
  TooltipTrigger,
} from "@/components/ui/tooltip";
import type { Locale } from "@/i18n/config";
import { MAX_MESSAGE_CHARS } from "@/lib/ai/limits";
import type { Effort, ModelId } from "@/lib/ai/models";
import {
  isConvertedUpload,
  UPLOAD_ACCEPT,
  UPLOAD_ACCEPT_WITH_RECORDINGS,
  uploadTypeOf,
} from "@/lib/attachments/file-types";
import type { ConnectionState } from "@/lib/chat-ui/chat-session";
import { withoutQuotes } from "@/lib/chat-ui/reply-format";
import type { ToolPermissionMode } from "@/lib/connections/types";
import type { DictationClient } from "@/lib/dictation/client";
import {
  DictationAlertBlock,
  DictationButton,
  type DictationMicrophoneMenu,
  DictationMirror,
  DictationToolbarStart,
} from "./composer-dictation";
import { onEnter } from "./enter-key";
import { ModelPicker } from "./model-picker";
import { ReplyChips, type ReplyChipsProps } from "./reply-chips";
import { ComposerTrayFrame } from "./tray-parts";
import {
  type Dictation,
  type DictationPreview,
  useDictation,
} from "./use-dictation";
import {
  type DraftAttachment,
  holdsSend,
  isInFlight,
} from "./use-draft-attachments";

/*
 * The composer: PromptInput with attachment cards (progress, then
 * "Converting…" or "Transcribing…" while the server works on a sent file, failure with the
 * reason and retry, removal or cancel), the queue of messages typed while an
 * answer streams, the model and effort picker (which also holds the
 * permission mode: ask before acting, or not), the context meter, send and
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
  /** Stands in for the microphone, for dictation and the menu's meter (stories). */
  getStream?: (deviceId: string | null) => Promise<MediaStream>;
  /** Stands in for the browser's microphones in the menu (stories). */
  devices?: readonly MicSelectorDevice[];
  /** Shows a state without a microphone (stories). */
  preview?: DictationPreview;
}

export interface QueuedPrompt {
  id: string;
  text: string;
  files: number;
}

export type ComposerContext =
  { used: number; limit: number } | { percent: number };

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
  /** The server transcribes audio and video: offer them too. */
  recordings?: boolean;
  onRemoveAttachment: (localId: string) => void;
  onRetryAttachment: (localId: string) => void;
  /** Text was pasted: true when it was attached instead (a long one). */
  onPasteText?: (text: string) => boolean;
  /** Put a pasted attachment's text into the field after all. */
  onAttachmentToText?: (localId: string) => void;
  /** Replies to passages of the conversation, sent with the text. */
  replies?: ReplyChipsProps;
  queue: readonly QueuedPrompt[];
  onRemoveQueued: (id: string) => void;
  onEditQueued: (id: string) => void;
  model: ModelId;
  effort: Effort;
  onModelChange: (next: { model: ModelId; effort: Effort }) => void;
  /**
   * Whether the assistant asks before acting (the account's setting, the
   * same in every chat), chosen in the model picker. `mode` is null until
   * known; without this prop the model picker leaves it out.
   */
  permission?: {
    mode: ToolPermissionMode | null;
    saving: boolean;
    onChange: (mode: ToolPermissionMode) => void;
  };
  /**
   * How full the context window is: token figures for an admin, a whole
   * percentage for everyone else (`ContextMeter`'s two modes).
   */
  context?: ComposerContext;
  /** "Compact now" in the context meter; absent when it makes no sense. */
  onCompact?: () => void;
  connection: ConnectionState;
  onReconnect?: () => void;
  /** The composer's root, for focusing its field from outside. */
  rootRef?: RefObject<HTMLDivElement | null>;
  placeholder?: string;
  disabled?: boolean;
  /** Typing works but nothing can be sent (offline). */
  sendBlocked?: boolean;
  /**
   * What the chat's latest answer waits for (`chat-tray.tsx`), on the
   * composer: the decision sits where the user types.
   */
  tray?: ReactNode;
  footer?: ReactNode;
  /** Something else takes its place for now: a dictation finishes. */
  covered?: boolean;
  /** Live dictation; absent when the server has it off (no microphone). */
  dictation?: ComposerDictation;
}

const acceptedFiles = (recordings = false) =>
  recordings ? UPLOAD_ACCEPT_WITH_RECORDINGS : UPLOAD_ACCEPT;

type AttachmentTranslator = ReturnType<
  typeof useTranslations<"chat.attachment">
>;

/** The card's detail line, and its full text when the line may truncate. */
function attachmentDetail(
  item: DraftAttachment,
  t: AttachmentTranslator,
  locale: Locale,
): {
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
      return {
        text: t("uploading", {
          progress: Math.round(item.progress * 100) / 100,
        }),
      };
    case "processing":
      if (item.recordingId) {
        return { text: t("transcribing") };
      }
      return {
        text: isConvertedUpload(file) ? t("converting") : t("processing"),
      };
    case "error": {
      const text = item.error ?? t("uploadFailed");
      return { text, title: text };
    }
    default: {
      const pages = item.uploaded?.pages;
      // The size of the file the user picked (and gets back), not of what
      // the model reads.
      const facts = [
        t(`types.${uploadTypeOf(file)}`),
        pages ? t("pages", { count: pages }) : null,
        formatFileSize(item.size, locale),
      ]
        .filter(Boolean)
        .join(" · ");
      if (item.uploaded?.truncated) {
        return {
          text: t("truncated"),
          title: t("truncatedDetail", { facts }),
          tone: "warning",
        };
      }
      if (item.uploaded?.silent) {
        return { text: t("noSpeech"), title: facts, tone: "warning" };
      }
      return { text: facts, title: facts };
    }
  }
}

function AttachmentCard({
  item,
  onRemove,
  onRetry,
  onToText,
}: {
  item: DraftAttachment;
  onRemove: () => void;
  onRetry: () => void;
  onToText?: () => void;
}) {
  const t = useTranslations("chat.attachment");
  const locale = useLocale();
  const detail = attachmentDetail(item, t, locale);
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
          <AttachmentAction
            aria-label={t("retry", { name: item.name })}
            onClick={onRetry}
          >
            <RotateCcwIcon />
          </AttachmentAction>
        ) : null}
        {onToText ? (
          <Tooltip>
            <TooltipTrigger
              render={
                <AttachmentAction
                  aria-label={t("toText", { name: item.name })}
                  onClick={onToText}
                />
              }
            >
              <TextCursorInputIcon />
            </TooltipTrigger>
            <TooltipContent>{t("toTextTooltip")}</TooltipContent>
          </Tooltip>
        ) : null}
        <AttachmentAction
          aria-label={
            isInFlight(item)
              ? t("cancel", { name: item.name })
              : t("remove", { name: item.name })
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
  const t = useTranslations("chat.composer");
  return (
    <PromptInputQueue aria-label={t("queueLabel")} actionsVisibility="hover">
      <PromptInputQueueList>
        {queue.map((item) => (
          <PromptInputQueueItem key={item.id}>
            <PromptInputQueueItemBody className="ps-1">
              <PromptInputQueueItemIcon />
              <PromptInputQueueItemContent>
                {withoutQuotes(item.text) ||
                  t("queuedAttachments", { count: item.files })}
              </PromptInputQueueItemContent>
            </PromptInputQueueItemBody>
            <PromptInputQueueItemActions>
              <PromptInputQueueItemAction
                aria-label={t("editQueued")}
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
          <DictationMirror store={speech.store} />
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
}): { label: SendLabel; disabled: boolean | undefined } {
  if (state.dictating) {
    return {
      label: "send",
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

/**
 * While running the button queues what there is to send (`false`: also
 * replies or files without a text), or stops (undefined).
 */
function runningSendDisabled(
  stopping: boolean,
  hasContent: boolean,
  uploading: boolean,
): boolean | undefined {
  if (hasContent) {
    return uploading;
  }
  return stopping ? true : undefined;
}

/** The send button's name, a key of `chat.composer`. */
type SendLabel = "queueMessage" | "stopping" | "stop" | "send";

function sendLabel(
  running: boolean,
  hasContent: boolean,
  stopping: boolean,
): SendLabel {
  if (running && hasContent) {
    return "queueMessage";
  }
  if (running) {
    return stopping ? "stopping" : "stop";
  }
  return "send";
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
  const { devices, getStream } = props.dictation;
  const microphone = useDictationMicrophone({ devices });
  const speech = useDictation({
    value: props.value,
    onValueChange: props.onValueChange,
    onSubmit: props.onSubmit,
    fieldRef,
    client: props.dictation.client,
    deviceId: microphone.deviceId,
    onSessionEnd: props.dictation.onSessionEnd,
    getStream,
    preview: props.dictation.preview,
  });
  const finish = useEffectEvent(() => speech.finish());
  const covered = props.covered ?? false;
  useEffect(() => {
    if (covered) {
      finish();
    }
  }, [covered]);
  const menu: DictationMicrophoneMenu = {
    microphone,
    nudge: speech.nudge,
    onDismissNudge: speech.dismissNudge,
    onSwitch: speech.switchMicrophone,
    devices,
    getStream,
  };
  return (
    <ComposerBody
      {...props}
      speech={speech}
      dictationButton={
        <DictationButton disabled={props.disabled ?? false} menu={menu} />
      }
      fieldRef={fieldRef}
    />
  );
}

function ComposerBody(
  props: ComposerProps & {
    speech: Dictation | null;
    /** The microphone and its menu, with dictation. */
    dictationButton?: ReactNode;
    fieldRef?: RefObject<HTMLDivElement | null>;
  },
) {
  const t = useTranslations("chat.composer");
  // The refs come out of `props` first: the React Compiler treats an object
  // it reads a ref from as a ref, and would not compile the rest.
  const { speech, rootRef, fieldRef } = props;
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
  const uploading = attachments.some(holdsSend);
  const ready = attachments.some((item) => item.state === "done");
  const replying = (props.replies?.replies.length ?? 0) > 0;
  const hasContent = value.trim().length > 0 || ready || replying;
  const canSubmit = hasContent && !uploading && !disabled && !props.sendBlocked;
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

  const placeholder = props.placeholder ?? t("placeholder");
  const textarea = (
    <PromptInputTextarea
      placeholder={placeholder}
      aria-label={t("messageLabel")}
      dir="auto"
      // While dictating the words arrive in the mirror above it; the field
      // keeps focus (Enter sends, Escape cancels) but takes no typing.
      readOnly={dictating}
      className={cn(dictating && "opacity-0")}
      onPaste={(event) => {
        // Pasted files were taken on the way up (`FileDropArea`).
        if (
          !event.defaultPrevented &&
          props.onPasteText?.(event.clipboardData.getData("text/plain"))
        ) {
          event.preventDefault();
        }
      }}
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
      <PromptInputAttach tooltip={t("attachTooltip")} />
      <ModelPicker
        model={props.model}
        effort={props.effort}
        onChange={props.onModelChange}
        permission={props.permission}
      />
    </>
  );
  // Not while dictating (its text is put together from the field as it was),
  // nor when the message would be too long to send.
  const toText = (item: DraftAttachment) =>
    props.onAttachmentToText &&
    item.paste?.text !== undefined &&
    !dictating &&
    value.length + item.paste.text.length <= MAX_MESSAGE_CHARS
      ? () => props.onAttachmentToText?.(item.localId)
      : undefined;
  const attachmentCards = (
    <PromptInputAttachments aria-label={t("attachmentsLabel")}>
      {attachments.map((item) => (
        <AttachmentCard
          key={item.localId}
          item={item}
          onRemove={() => props.onRemoveAttachment(item.localId)}
          onRetry={() => props.onRetryAttachment(item.localId)}
          onToText={toText(item)}
        />
      ))}
    </PromptInputAttachments>
  );
  const send = (
    <PromptInputSend
      aria-label={t(sendButton.label)}
      disabled={sendButton.disabled}
    />
  );

  const shell = (
    <ComposerShell
      speech={speech}
      fieldRef={fieldRef}
      attachments={
        <>
          {props.replies ? <ReplyChips {...props.replies} /> : null}
          {attachmentCards}
        </>
      }
      textarea={textarea}
      toolbarStart={toolbarStart}
      toolbarEnd={
        <>
          {props.context ? (
            <ContextMeter {...props.context} onCompact={props.onCompact} />
          ) : null}
          {props.dictationButton}
          {send}
        </>
      }
    />
  );

  return (
    <div ref={rootRef} className="relative">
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
      <ComposerTrayFrame tray={props.tray}>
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
          accept={acceptedFiles(props.recordings)}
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
        </PromptInput>
      </ComposerTrayFrame>
      {props.footer ? (
        <PromptInputFooter>{props.footer}</PromptInputFooter>
      ) : null}
    </div>
  );
}
