"use client";

import { cn } from "cn";
import { ChevronDownIcon } from "lucide-react";
import { useTranslations } from "next-intl";
import {
  type ReactNode,
  useLayoutEffect,
  useRef,
  useState,
  useSyncExternalStore,
} from "react";
import { MicrophoneOptions } from "@/components/dictation/microphone-options";
import type { DictationMicrophone } from "@/components/dictation/use-dictation-microphone";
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
  MicSelector,
  type MicSelectorDevice,
  MicSelectorPopover,
  MicSelectorTrigger,
  useMicSelector,
} from "@/components/ui/mic-selector";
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
 * - `DictationButton`: one pill with the microphone (Stop in the same slot
 *   while dictating) and a narrow chevron that opens the microphone menu.
 *   Nothing heard at the start (`nudge`): the pill gets a ring and a tip
 *   opens over the chevron by itself.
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

/** What the microphone menu needs from the composer. */
export interface DictationMicrophoneMenu {
  microphone: DictationMicrophone;
  /** Nothing heard at the start of a session. */
  nudge: boolean;
  onDismissNudge: () => void;
  /** A device was picked while dictating: listen to it now. */
  onSwitch: (deviceId: string | null) => void;
  /** A fixed list in place of the browser's (stories). */
  devices?: readonly MicSelectorDevice[];
  /** Opens a device for the menu's level meter (stories). */
  getStream?: (deviceId: string | null) => Promise<MediaStream>;
}

const HALF = "bg-transparent hover:bg-default-hover active:bg-default-hover";

export function DictationButton({
  disabled,
  menu,
}: {
  disabled: boolean;
  menu: DictationMicrophoneMenu;
}) {
  const t = useTranslations("chat.dictation");
  return (
    <div
      data-slot="dictation-button"
      data-nudge={menu.nudge || undefined}
      className="inline-flex shrink-0 items-center rounded-full bg-default text-default-foreground transition-shadow duration-200 ease-out data-nudge:ring-2 data-nudge:ring-primary motion-reduce:transition-none"
    >
      <Tooltip>
        <TooltipTrigger
          delay={0}
          render={
            <SpeechInputTrigger
              shortcut={DICTATION_SHORTCUT}
              aria-label={t("dictate")}
              disabled={disabled}
              className={cn(HALF, "rounded-e-none")}
            />
          }
        />
        <TooltipContent>
          {t("dictate")}
          <ShortcutKeys />
        </TooltipContent>
      </Tooltip>
      <SpeechInputConfirmButton
        variant="tertiary"
        className={cn(HALF, "rounded-e-none")}
      />
      <MicrophoneMenu disabled={disabled} menu={menu} />
    </div>
  );
}

/**
 * The chevron and its menu. While dictating, the menu's meter reads the
 * live microphone (no second one opens) and a pick switches at once. A
 * chosen device that is unplugged is not forgotten: the selector's own
 * fallback (a null while the menu is closed) is ignored, and the choice
 * resolves to the default until the device is back.
 */
function MicrophoneMenu({
  disabled,
  menu,
}: {
  disabled: boolean;
  menu: DictationMicrophoneMenu;
}) {
  const speech = useSpeechInput();
  const [open, setOpen] = useState(false);
  return (
    <MicSelector
      variant="icon"
      deviceId={menu.microphone.deviceId}
      onDeviceChange={(deviceId) => {
        if (deviceId === null && !open) {
          return;
        }
        menu.microphone.choose(deviceId);
        menu.onSwitch(deviceId);
      }}
      devices={menu.devices}
      getStream={menu.getStream}
      stream={speech.stream}
      open={open}
      onOpenChange={(next) => {
        setOpen(next);
        if (next) {
          menu.onDismissNudge();
        }
      }}
      disabled={disabled}
    >
      <MicrophoneTrigger
        nudge={menu.nudge && !open}
        onDismissNudge={menu.onDismissNudge}
      />
      <MicSelectorPopover side="top" align="end">
        <MicrophoneOptions />
      </MicSelectorPopover>
    </MicSelector>
  );
}

function MicrophoneTrigger({
  nudge,
  onDismissNudge,
}: {
  nudge: boolean;
  onDismissNudge: () => void;
}) {
  const t = useTranslations("chat.dictation.microphone");
  const { open, device, shownStatus } = useMicSelector();
  const [hovered, setHovered] = useState(false);
  const name = shownStatus === "ready" ? device?.label : undefined;
  const tip = name ? t("nudge.body", { name }) : t("nudge.bodyWithoutName");
  return (
    <>
      <Tooltip
        open={!open && (nudge || hovered)}
        onOpenChange={(next) => {
          setHovered(next);
          if (!next && nudge) {
            onDismissNudge();
          }
        }}
      >
        <TooltipTrigger
          delay={0}
          render={
            <MicSelectorTrigger
              aria-label={t("choose")}
              data-nudge={nudge || undefined}
              className={cn(
                HALF,
                "h-10 w-6 rounded-s-none rounded-e-full pe-0.5 md:h-9 [&>svg]:size-3.5 [&>svg]:text-muted-foreground data-nudge:[&>svg]:text-primary",
              )}
            />
          }
        >
          <ChevronDownIcon aria-hidden="true" />
        </TooltipTrigger>
        <TooltipContent
          side="top"
          align="end"
          className={cn(nudge && "max-w-64 flex-col items-start gap-0.5 p-2.5")}
        >
          {nudge ? (
            <>
              <span className="font-medium text-foreground">
                {t("nudge.title")}
              </span>
              <span className="text-muted-foreground">{tip}</span>
            </>
          ) : (
            t("choose")
          )}
        </TooltipContent>
      </Tooltip>
      <span role="status" className="sr-only">
        {nudge ? t("nudge.announcement", { tip }) : null}
      </span>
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
