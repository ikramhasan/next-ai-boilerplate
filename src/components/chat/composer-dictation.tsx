"use client";

import { cn } from "cn";
import { useTranslations } from "next-intl";
import {
  type ReactNode,
  useLayoutEffect,
  useRef,
  useSyncExternalStore,
} from "react";
import {
  ChatError,
  ChatErrorAction,
  ChatErrorActions,
  ChatErrorDescription,
  ChatErrorHeader,
  ChatErrorIcon,
  ChatErrorRetry,
  ChatErrorTitle,
} from "@/components/ui/chat-error";
import { Kbd, KbdGroup } from "@/components/ui/kbd";
import {
  PromptInputTextareaMirror,
  PromptInputToolbarStart,
} from "@/components/ui/prompt-input";
import {
  SpeechInputBar,
  SpeechInputCancelButton,
  SpeechInputConfirmButton,
  SpeechInputIdle,
  SpeechInputIndicator,
  SpeechInputRetryButton,
  SpeechInputStatus,
  SpeechInputTimer,
  SpeechInputTrigger,
  useSpeechInput,
} from "@/components/ui/speech-input";
import {
  Tooltip,
  TooltipContent,
  TooltipTrigger,
} from "@/components/ui/tooltip";
import { Waveform } from "@/components/ui/waveform";
import { useIsMac } from "../app-shell/shortcuts";
import type { DictationAlert, DictationViewStore } from "./use-dictation";

/*
 * The composer's dictation parts, all inside its `SpeechInput`:
 *
 * - `DictationMirror` over the message field while dictating: the text as
 *   it will be saved, then the provisional words in a lighter tone, kept
 *   scrolled to them. The field itself is read-only and invisible under it
 *   (same box, same type), so nothing moves when it comes or goes.
 * - `DictationToolbarStart`: the toolbar's start (attach, model) and the
 *   recording bar (dot, timer, a compact waveform, notices, Cancel) share
 *   one grid cell and cross-fade.
 * - `DictationButton`: the microphone, and Stop in the same slot.
 * - `DictationAlertBlock`: a refused session or a broken stream, as the
 *   chat shows a refused message (`ChatError`).
 */

/** Presses the microphone from anywhere, also from the message field. */
const DICTATION_SHORTCUT = "mod+shift+space";

export function DictationMirror({ store }: { store: DictationViewStore }) {
  const t = useTranslations("chat.dictation");
  const view = useSyncExternalStore(store.subscribe, store.get, () => null);
  const ref = useRef<HTMLDivElement>(null);
  const tailRef = useRef<HTMLSpanElement>(null);
  const shown = view !== null;

  // Start where the field was scrolled, so nothing jumps.
  useLayoutEffect(() => {
    const mirror = ref.current;
    const field = mirror?.parentElement?.querySelector("textarea");
    if (shown && mirror && field) {
      mirror.scrollTop = field.scrollTop;
    }
  }, [shown]);

  // Keep the live words in view.
  useLayoutEffect(() => {
    const mirror = ref.current;
    const tail = tailRef.current;
    if (!(mirror && tail && view)) {
      return;
    }
    const lineTop = tail.offsetTop;
    const lineBottom = lineTop + tail.offsetHeight;
    const style = getComputedStyle(mirror);
    const padBottom = Number.parseFloat(style.paddingBottom) || 0;
    const padTop = Number.parseFloat(style.paddingTop) || 0;
    if (lineBottom + padBottom > mirror.scrollTop + mirror.clientHeight) {
      mirror.scrollTop = lineBottom + padBottom - mirror.clientHeight;
    } else if (lineTop - padTop < mirror.scrollTop) {
      mirror.scrollTop = Math.max(0, lineTop - padTop);
    }
  }, [view]);

  if (!view) {
    return null;
  }
  const empty = !(view.committed || view.interim || view.rest);
  return (
    <PromptInputTextareaMirror
      ref={ref}
      dir="auto"
      className="pointer-events-none"
    >
      {view.committed}
      <span
        data-slot="dictation-interim"
        className="text-muted-foreground transition-colors duration-150"
      >
        {view.interim}
      </span>
      <span ref={tailRef} />
      {view.rest}
      {empty ? (
        <span className="text-field-placeholder">{t("listening")}</span>
      ) : null}
      {/* A trailing line break still makes a line, as in the textarea. */}
      {"\u200b"}
    </PromptInputTextareaMirror>
  );
}

export function DictationToolbarStart({ children }: { children: ReactNode }) {
  return (
    <div className="grid min-w-0 flex-1 items-center">
      <SpeechInputIdle render={<PromptInputToolbarStart />}>
        {children}
      </SpeechInputIdle>
      <SpeechInputBar className="min-w-0 pe-1">
        <SpeechInputIndicator className="ms-2" />
        <SpeechInputTimer />
        <Waveform className="w-auto max-w-36 min-w-12 flex-1" />
        <SpeechInputStatus />
        <SpeechInputRetryButton className="shrink-0" />
        <SpeechInputCancelButton size="icon-sm" className="ms-auto md:size-8" />
      </SpeechInputBar>
    </div>
  );
}

function ShortcutKeys() {
  const mac = useIsMac();
  return (
    <KbdGroup aria-hidden className="ms-1.5">
      <Kbd variant="light" className="h-auto px-0 text-current/70">
        {mac ? "⌘" : "Ctrl"}
      </Kbd>
      <Kbd variant="light" className="h-auto px-0 text-current/70">
        {mac ? "⇧" : "Shift"}
      </Kbd>
      <Kbd variant="light" className="h-auto px-0 text-current/70">
        Space
      </Kbd>
    </KbdGroup>
  );
}

export function DictationButton({ disabled }: { disabled: boolean }) {
  const t = useTranslations("chat.dictation");
  return (
    <>
      <Tooltip>
        <TooltipTrigger
          delay={0}
          render={
            <SpeechInputTrigger
              shortcut={DICTATION_SHORTCUT}
              aria-label={t("dictate")}
              disabled={disabled}
              className="bg-default text-default-foreground hover:bg-default-hover"
            />
          }
        />
        <TooltipContent>
          {t("dictate")}
          <ShortcutKeys />
        </TooltipContent>
      </Tooltip>
      <SpeechInputConfirmButton variant="tertiary" />
    </>
  );
}

export function DictationAlertBlock({
  alert,
  onDismiss,
}: {
  alert: DictationAlert;
  onDismiss: () => void;
}) {
  const t = useTranslations("chat.dictation");
  const speech = useSpeechInput();
  return (
    <ChatError
      kind={alert.kind}
      data-slot="dictation-alert"
      className={cn(
        "mb-2 transition-[opacity,translate] duration-200 ease-out starting:opacity-0 motion-safe:starting:translate-y-1",
      )}
    >
      <ChatErrorHeader>
        <ChatErrorIcon />
        <ChatErrorTitle>{t(`titles.${alert.title}`)}</ChatErrorTitle>
        <ChatErrorDescription>
          {t(`reasons.${alert.reason}`)}
        </ChatErrorDescription>
      </ChatErrorHeader>
      <ChatErrorActions>
        {alert.retryable ? (
          <ChatErrorRetry
            retryAfter={alert.retryAfter}
            onClick={() => speech.start()}
          />
        ) : null}
        <ChatErrorAction onClick={onDismiss}>{t("dismiss")}</ChatErrorAction>
      </ChatErrorActions>
    </ChatError>
  );
}
