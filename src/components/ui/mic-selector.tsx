"use client";

import { Select as SelectPrimitive } from "@base-ui/react/select";
import { cva } from "class-variance-authority";
import { cn } from "cn";
import {
  CheckIcon,
  ChevronDownIcon,
  HeadphonesIcon,
  MicIcon,
  MicOffIcon,
  TriangleAlertIcon,
  UsbIcon,
} from "lucide-react";
import { useLocale, useTranslations } from "next-intl";
import {
  type ComponentProps,
  type CSSProperties,
  createContext,
  type ReactNode,
  type RefObject,
  use,
  useEffect,
  useEffectEvent,
  useId,
  useRef,
  useState,
} from "react";
import { Button } from "@/components/ui/button";
import { Spinner } from "@/components/ui/spinner";
import { useAudioLevels } from "@/hooks/use-audio-levels";
import { intlLocale, type Locale } from "@/i18n/config";

// HeroUI Pro Mic Selector: a microphone picker with mute and a live input
// meter. `split` (default) is a 36px `bg-default` pill: a 36px ghost mute
// toggle (10px padding around its 16px glyph, 12px/10px with a waveform), a
// 1px × 20px divider at 12% ink, and a transparent select trigger (12px
// padding, 6px gap, a 14px medium name capped at 160px, a muted chevron).
// `select` is a labeled settings field (`bg-fill`, 12px corners), `icon` a
// 32px round button. The 320px overlay popover (16px corners, 6px padding)
// opens 8px below the pill, start aligned, with the HeroUI Select motion
// (`motion-listbox`: 0.95 + 4px, 150ms). Inside: an "Input device" heading,
// 36px rows with 10px corners (a 16px kind icon, the name, a 20px "Default"
// chip that turns `bg-overlay` on hover, a check in the emphasis color) and a
// footer under a separator with "Input level" and sixteen 6×14px capsules
// (2px gap, unlit at 16% ink) lit as one fill from the left. Each permission
// state (prompt, denied, empty, unavailable, unsupported) swaps the list for
// a centered block: a 40px soft tile (red when blocked or failed), a title, a
// muted line and a small action. Parts arriving in the open popover fade in
// over 150ms; the mute glyph cross-fades with a 0.9 scale. The meter and
// waveform read `useAudioLevels` and write straight to the DOM.
//
// Composition: the root owns the behaviour (device list, permission state
// machine, picked device, mute, the meter's preview stream) and exposes it
// through context and `useMicSelector()`. You compose the trigger, popover,
// status screens (one `MicSelectorStatus` per state), the device rows (a
// render function on `MicSelectorList`) and the footer yourself.

type MicSelectorState =
  | "prompt"
  | "requesting"
  | "ready"
  | "denied"
  | "empty"
  | "unavailable"
  | "unsupported";

/** A state a status screen can show for (every state but "requesting"). */
type MicSelectorShownState = Exclude<MicSelectorState, "requesting">;

type MicSelectorDeviceKind = "microphone" | "headset" | "usb";

interface MicSelectorDevice {
  id: string;
  label: string;
  /** The system default. Without one, the first device is the default. */
  isDefault?: boolean;
  /** Inferred from the label when omitted. */
  kind?: MicSelectorDeviceKind;
  groupId?: string;
  /** A device that left: shown with a "Disconnected" note and not pickable. */
  isDisconnected?: boolean;
}

type MicSelectorAnnouncement =
  { status: MicSelectorState } | { switchedTo: MicSelectorDevice };

type MicSelectorVariant = "split" | "select" | "icon";
type MicSelectorColor = "accent" | "default" | "current";

const NO_INPUT: readonly MicSelectorState[] = [
  "denied",
  "empty",
  "unavailable",
  "unsupported",
];

const NOT_READY: readonly MicSelectorShownState[] = [
  "prompt",
  "denied",
  "empty",
  "unavailable",
  "unsupported",
];

// The analyser reports a voice-band average where a quiet room already reads
// ~0.15 and speech ~0.45–0.7, so the meter maps that window onto 0..1.
const NOISE_FLOOR = 0.15;
const LEVEL_RANGE = 0.6;

function toMeterLevel(raw: number) {
  return Math.min(1, Math.max(0, (raw - NOISE_FLOOR) / LEVEL_RANGE));
}

function inferKind(label: string): MicSelectorDeviceKind {
  if (
    /airpods|headset|headphone|earbud|buds|hands-?free|bluetooth/i.test(label)
  )
    return "headset";
  if (
    /usb|shure|yeti|r[oø]de|focusrite|scarlett|elgato|hyperx|razer|audio interface|\bmv\d/i.test(
      label,
    )
  )
    return "usb";
  return "microphone";
}

// Chrome lists the system default twice: as itself and as a "default" entry
// ("Default - MacBook Pro Microphone"), plus "communications" on Windows.
// Keep the real devices and mark the default's twin. A device the browser
// gives no name keeps an empty label; `MicSelector` names it ("Microphone 2").
function toDevices(inputs: MediaDeviceInfo[]): MicSelectorDevice[] {
  const real = inputs.filter(
    (input) =>
      input.deviceId !== "" &&
      input.deviceId !== "default" &&
      input.deviceId !== "communications",
  );
  const alias = inputs.find((input) => input.deviceId === "default");
  const defaultId = alias
    ? (real.find(
        (input) =>
          input.groupId === alias.groupId && alias.label.endsWith(input.label),
      )?.deviceId ??
      real.find((input) => input.groupId === alias.groupId)?.deviceId)
    : real[0]?.deviceId;
  return real.map((input) => ({
    id: input.deviceId,
    label: input.label,
    groupId: input.groupId,
    isDefault: input.deviceId === defaultId,
    kind: inferKind(input.label),
  }));
}

function statusFromError(error: unknown): MicSelectorShownState {
  const name = error instanceof Error ? error.name : "";
  if (
    name === "NotAllowedError" ||
    name === "SecurityError" ||
    name === "PermissionDeniedError"
  )
    return "denied";
  if (
    name === "NotFoundError" ||
    name === "DevicesNotFoundError" ||
    name === "OverconstrainedError"
  )
    return "empty";
  if (name === "TypeError") return "unsupported";
  return "unavailable";
}

function openMicrophone(deviceId: string | null) {
  return navigator.mediaDevices.getUserMedia({
    audio: deviceId ? { deviceId: { exact: deviceId } } : true,
  });
}

function stopTracks(stream: MediaStream) {
  for (const track of stream.getTracks()) track.stop();
}

function useControllable<T>(
  value: T | undefined,
  defaultValue: T,
  onChange?: (value: T) => void,
) {
  const [inner, setInner] = useState(defaultValue);
  const controlled = value !== undefined;
  const current = controlled ? value : inner;
  const set = (next: T) => {
    if (!controlled) setInner(next);
    onChange?.(next);
  };
  return [current, set] as const;
}

interface MicSelectorContextValue {
  variant: MicSelectorVariant;
  color: MicSelectorColor;
  /** The root state, "requesting" while the browser answers. */
  status: MicSelectorState;
  /** The state the Status blocks show: the one a pending request started from. */
  shownStatus: MicSelectorShownState;
  isPending: boolean;
  devices: readonly MicSelectorDevice[];
  /** The picked device, or the default one while following the system. */
  device: MicSelectorDevice | null;
  muted: boolean;
  setMuted: (muted: boolean) => void;
  /** Muted, or no input reaches the page. */
  silent: boolean;
  open: boolean;
  disabled: boolean;
  /** The root's own stream (a call's), metered by the waveform. */
  stream: MediaStream | null;
  level: number | undefined;
  /** What the level meter reads: the root's stream, else the list's preview. */
  meterStream: MediaStream | null;
  changed: boolean;
  request: () => void;
  refresh: () => void;
  setMeterCount: (update: (count: number) => number) => void;
  rootRef: RefObject<HTMLDivElement | null>;
  popupRef: RefObject<HTMLDivElement | null>;
  keyboardOpenRef: RefObject<boolean>;
  descriptionId: string;
  hasDescription: boolean;
  setHasDescription: (has: boolean) => void;
  listHeaderId: string;
  hasListHeader: boolean;
  setHasListHeader: (has: boolean) => void;
}

const MicSelectorContext = createContext<MicSelectorContextValue | null>(null);

function useMicSelectorContext() {
  const context = use(MicSelectorContext);
  if (!context) {
    throw new Error("MicSelector parts must be used inside <MicSelector>.");
  }
  return context;
}

/** Reads the selector's state and actions from a part of your own. */
function useMicSelector() {
  const {
    status,
    shownStatus,
    isPending,
    devices,
    device,
    muted,
    setMuted,
    silent,
    open,
    disabled,
    request,
    refresh,
  } = useMicSelectorContext();
  return {
    /** The root state, "requesting" while the browser answers. */
    status,
    /** The state the status screens show: the one a pending request started from. */
    shownStatus,
    isPending,
    devices,
    /** The picked device, or the default one while following the system. */
    device,
    muted,
    setMuted,
    /** Muted, or no input reaches the page. */
    silent,
    open,
    disabled,
    /** Asks for the microphone (what a status action does by default). */
    request,
    /** Reads the devices again (what the "empty" action does by default). */
    refresh,
  };
}

const rootVariants = cva(
  "group/mic-selector relative max-w-full min-w-0 text-foreground [--mic-selector-height:36px] data-disabled:status-disabled data-pending:*:invisible",
  {
    variants: {
      variant: {
        split: "inline-flex h-9 items-center rounded-full bg-default",
        select: "flex w-full flex-col items-stretch gap-1",
        icon: "inline-flex items-center",
      },
    },
  },
);

function MicSelector({
  variant = "split",
  color = "accent",
  deviceId: deviceIdProp,
  defaultDeviceId = null,
  onDeviceChange,
  muted: mutedProp,
  defaultMuted = false,
  onMutedChange,
  devices: devicesProp,
  getStream,
  stream = null,
  level,
  status: statusProp,
  onStatusChange,
  announcementLabel,
  onError,
  disabled = false,
  open: openProp,
  defaultOpen = false,
  onOpenChange,
  className,
  children,
  "aria-label": ariaLabel,
  ...props
}: Omit<ComponentProps<"div">, "color"> & {
  /** Mute and device in one pill, a labeled settings field, or a 32px button. */
  variant?: MicSelectorVariant;
  /** Ink for the check, the primary action and the lit meter. */
  color?: MicSelectorColor;
  /** The picked device when controlled. `null` follows the system default. */
  deviceId?: string | null;
  defaultDeviceId?: string | null;
  /** Called when a device is picked, and with `null` when an unplugged device falls back to the default. */
  onDeviceChange?: (deviceId: string | null) => void;
  /** Muted when controlled. Apply it to your own stream. */
  muted?: boolean;
  defaultMuted?: boolean;
  onMutedChange?: (muted: boolean) => void;
  /** Your own device list, such as a call SDK's. Turns the browser's list off. */
  devices?: readonly MicSelectorDevice[];
  /** Opens a device for the meter's preview (`getUserMedia` by default). Its tracks are stopped when the preview ends. */
  getStream?: (deviceId: string | null) => Promise<MediaStream>;
  /** A live stream you own, such as a call's microphone. Metered, never stopped or changed. */
  stream?: MediaStream | null;
  /** A level from 0 to 1 from a call SDK, drawn when there is no stream. */
  level?: number;
  /** Overrides the state, such as for a preview. No microphone is touched and the actions do nothing. */
  status?: MicSelectorState;
  /** Called with each new state, never the first. */
  onStatusChange?: (status: MicSelectorState) => void;
  /** Text announced for a new state or a fallback. Without it a state says its shown title. */
  announcementLabel?: (event: MicSelectorAnnouncement) => string | undefined;
  /** Called when the microphone can't be opened. */
  onError?: (error: unknown) => void;
  /** Dims the control, ignores presses, and opens no microphone. */
  disabled?: boolean;
  open?: boolean;
  defaultOpen?: boolean;
  onOpenChange?: (open: boolean) => void;
}) {
  const rootRef = useRef<HTMLDivElement>(null);
  const popupRef = useRef<HTMLDivElement>(null);
  const announcerRef = useRef<HTMLSpanElement>(null);
  const keyboardOpenRef = useRef(false);
  const syncRef = useRef<(() => void) | null>(null);
  const descriptionId = useId();
  const [hasDescription, setHasDescription] = useState(false);
  const listHeaderId = useId();
  const [hasListHeader, setHasListHeader] = useState(false);

  const [deviceId, setDeviceId] = useControllable(
    deviceIdProp,
    defaultDeviceId,
    onDeviceChange,
  );
  const [muted, setMuted] = useControllable(
    mutedProp,
    defaultMuted,
    onMutedChange,
  );
  const [open, setOpen] = useControllable(openProp, defaultOpen, onOpenChange);

  // Browser mode: the permission and the device list. Your own `devices`
  // turn it off; a `status` override touches nothing.
  const browserMode = devicesProp === undefined && statusProp === undefined;
  const [access, setAccess] = useState<MicSelectorShownState>("prompt");
  const [browserDevices, setBrowserDevices] = useState<MicSelectorDevice[]>([]);
  const [settled, setSettled] = useState(false);
  // A failure while opening a device the caller listed (devices mode).
  const [failure, setFailure] = useState<MicSelectorShownState | null>(null);
  const [requestFrom, setRequestFrom] = useState<MicSelectorShownState | null>(
    null,
  );
  const [previewStream, setPreviewStream] = useState<MediaStream | null>(null);
  const [meterCount, setMeterCount] = useState(0);
  const [changed, setChanged] = useState(false);

  const t = useTranslations("ui.micSelector");
  const devices =
    devicesProp ??
    browserDevices.map((item, index) =>
      item.label
        ? item
        : { ...item, label: t("unnamed", { number: index + 1 }) },
    );
  const baseStatus: MicSelectorShownState =
    statusProp === undefined || statusProp === "requesting"
      ? devicesProp !== undefined
        ? (failure ?? (devicesProp.length > 0 ? "ready" : "empty"))
        : access
      : statusProp;
  const shownStatus: MicSelectorShownState =
    requestFrom ?? (statusProp === "requesting" ? "prompt" : baseStatus);
  const status: MicSelectorState =
    requestFrom || statusProp === "requesting" ? "requesting" : baseStatus;
  const isPending = status === "requesting";
  const pending = browserMode && !settled;
  const silent = muted || NO_INPUT.includes(status);

  const defaultDevice =
    devices.find((device) => device.isDefault) ?? devices[0] ?? null;
  const device =
    (deviceId !== null && devices.find((item) => item.id === deviceId)) ||
    defaultDevice;

  const announce = (text: string | undefined) => {
    const announcer = announcerRef.current;
    if (!announcer || !text) return;
    announcer.textContent = "";
    requestAnimationFrame(() => {
      announcer.textContent = text;
    });
  };

  const openStream = (id: string | null) => (getStream ?? openMicrophone)(id);

  // Reads the permission and the inputs, then follows device and permission
  // changes. Nothing here opens a microphone.
  useEffect(() => {
    if (!browserMode) return;
    const media = navigator.mediaDevices;
    if (!media?.getUserMedia || !media.enumerateDevices) {
      setAccess("unsupported");
      setSettled(true);
      return;
    }
    let cancelled = false;
    let permission: PermissionStatus | undefined;
    const sync = async () => {
      let state: PermissionState | undefined;
      try {
        permission ??= await navigator.permissions?.query({
          name: "microphone" as PermissionName,
        });
        state = permission?.state;
      } catch {
        // Firefox and Safari may not know the "microphone" permission.
      }
      let inputs: MediaDeviceInfo[] = [];
      try {
        inputs = (await media.enumerateDevices()).filter(
          (input) => input.kind === "audioinput",
        );
      } catch {
        // Treated as no inputs.
      }
      if (cancelled) return;
      const list = toDevices(inputs);
      const allowed =
        state === "granted" || inputs.some((input) => input.label !== "");
      setBrowserDevices(list);
      setAccess(
        state === "denied"
          ? "denied"
          : allowed
            ? list.length > 0
              ? "ready"
              : "empty"
            : "prompt",
      );
      setSettled(true);
    };
    const handleChange = () => void sync();
    syncRef.current = handleChange;
    void sync().then(() => {
      if (!cancelled) permission?.addEventListener("change", handleChange);
    });
    media.addEventListener("devicechange", handleChange);
    return () => {
      cancelled = true;
      syncRef.current = null;
      media.removeEventListener("devicechange", handleChange);
      permission?.removeEventListener("change", handleChange);
    };
  }, [browserMode]);

  const reportError = useEffectEvent((error: unknown) => {
    onError?.(error);
    if (browserMode) setAccess(statusFromError(error));
    else setFailure(statusFromError(error));
  });

  const request = () => {
    if (statusProp !== undefined || disabled || isPending) return;
    setRequestFrom(shownStatus);
    openStream(deviceId)
      .then((opened) => {
        stopTracks(opened);
        setFailure(null);
        if (!browserMode) return;
        // Labels and ids appear once the microphone is allowed.
        return navigator.mediaDevices.enumerateDevices().then((all) => {
          const list = toDevices(
            all.filter((input) => input.kind === "audioinput"),
          );
          setBrowserDevices(list);
          setAccess(list.length > 0 ? "ready" : "empty");
        });
      })
      .catch((error: unknown) => {
        onError?.(error);
        if (browserMode) setAccess(statusFromError(error));
        else setFailure(statusFromError(error));
      })
      .finally(() => setRequestFrom(null));
  };

  const refresh = () => {
    if (statusProp !== undefined || disabled) return;
    setFailure(null);
    syncRef.current?.();
  };

  // The list previews the picked device while it is open, once the
  // microphone is allowed, and stops it when it closes.
  const wantsPreview =
    open &&
    meterCount > 0 &&
    status === "ready" &&
    !disabled &&
    stream === null &&
    statusProp === undefined;
  const previewDeviceId = deviceId;
  const startPreview = useEffectEvent((id: string | null) => openStream(id));
  useEffect(() => {
    if (!wantsPreview) return;
    let cancelled = false;
    let opened: MediaStream | null = null;
    startPreview(previewDeviceId).then(
      (next) => {
        if (cancelled) {
          stopTracks(next);
          return;
        }
        opened = next;
        setPreviewStream(next);
      },
      (error: unknown) => {
        if (!cancelled) reportError(error);
      },
    );
    return () => {
      cancelled = true;
      if (opened) stopTracks(opened);
      setPreviewStream(null);
    };
  }, [wantsPreview, previewDeviceId]);

  // An unplugged device falls back to the system default.
  const fallBack = useEffectEvent((next: MicSelectorDevice | null) => {
    setDeviceId(null);
    if (next) {
      announce(
        announcementLabel?.({ switchedTo: next }) ??
          t("switchedTo", { name: next.label }),
      );
    }
  });
  useEffect(() => {
    if (deviceId === null || status !== "ready" || devices.length === 0) return;
    if (devices.some((item) => item.id === deviceId)) return;
    fallBack(defaultDevice);
  }, [deviceId, status, devices, defaultDevice]);

  // Each new state is reported and announced (the first one is silent).
  const firstStatus = useRef<MicSelectorState | null>(null);
  const statusChanged = useEffectEvent((next: MicSelectorState) => {
    onStatusChange?.(next);
    const title = popupRef.current?.querySelector(
      "[data-slot=mic-selector-status]:not([data-hidden]) [data-slot=mic-selector-status-title]",
    )?.textContent;
    announce(
      announcementLabel?.({ status: next }) ??
        (next === "requesting" ? undefined : (title ?? undefined)),
    );
  });
  useEffect(() => {
    if (pending) return;
    if (firstStatus.current === null) {
      firstStatus.current = status;
      return;
    }
    statusChanged(status);
  }, [status, pending]);

  // The mute glyph only swaps with motion once something changed after the
  // first permission check settled.
  const signature = `${status}|${muted}|${deviceId}`;
  const firstSignature = useRef<string | null>(null);
  useEffect(() => {
    if (pending) return;
    if (firstSignature.current === null) {
      firstSignature.current = signature;
    } else if (signature !== firstSignature.current) {
      setChanged(true);
    }
  }, [signature, pending]);

  const meterStream =
    stream ?? (statusProp === undefined ? previewStream : null);
  const live = meterStream !== null || level !== undefined;

  const context: MicSelectorContextValue = {
    variant,
    color,
    status,
    shownStatus,
    isPending,
    devices,
    device,
    muted,
    setMuted,
    silent,
    open,
    disabled,
    stream,
    level,
    meterStream,
    changed,
    request,
    refresh,
    setMeterCount,
    rootRef,
    popupRef,
    keyboardOpenRef,
    descriptionId,
    hasDescription,
    setHasDescription,
    listHeaderId,
    hasListHeader,
    setHasListHeader,
  };

  return (
    <MicSelectorContext value={context}>
      <SelectPrimitive.Root<string>
        value={device?.id ?? null}
        onValueChange={(value) => {
          if (value === null) return;
          setDeviceId(value === defaultDevice?.id ? null : value);
        }}
        open={open}
        onOpenChange={(next) => setOpen(next)}
        disabled={disabled}
      >
        <div
          ref={rootRef}
          role="group"
          aria-label={
            ariaLabel ?? (variant === "select" ? undefined : t("microphone"))
          }
          data-slot="mic-selector"
          data-variant={variant}
          data-color={color}
          data-status={status}
          data-open={open || undefined}
          data-muted={muted || undefined}
          data-live={live || undefined}
          data-disabled={disabled || undefined}
          data-pending={pending || undefined}
          data-changed={changed || undefined}
          className={cn(rootVariants({ variant }), className)}
          {...props}
        >
          {children}
          <span
            ref={announcerRef}
            role="status"
            data-slot="mic-selector-announcer"
            className="sr-only"
          />
        </div>
      </SelectPrimitive.Root>
    </MicSelectorContext>
  );
}

/* -- Mute ------------------------------------------------------------------ */

// A mute button in the popover's footer is 32px and keeps its own corners.
const MicSelectorFooterContext = createContext(false);

/** Toggles mute. Shows `<MicSelectorMuteIcon />` unless you pass children; wrap it in a `TooltipTrigger` for a tooltip. */
function MicSelectorMuteButton({
  children,
  className,
  "aria-label": ariaLabel,
  onClick,
  ...props
}: ComponentProps<"button">) {
  const t = useTranslations("ui.micSelector");
  const { variant, muted, setMuted, silent, status, disabled, meterStream } =
    useMicSelectorContext();
  const inFooter = use(MicSelectorFooterContext);
  const noInput = NO_INPUT.includes(status);
  return (
    <button
      type="button"
      aria-label={ariaLabel ?? t("muteMicrophone")}
      aria-pressed={muted}
      disabled={disabled || noInput}
      data-muted={muted || undefined}
      data-silent={silent || undefined}
      data-live={meterStream !== null || undefined}
      onClick={(event) => {
        onClick?.(event);
        if (!event.defaultPrevented) setMuted(!muted);
      }}
      className={cn(
        "relative inline-flex h-[var(--mic-selector-height,36px)] shrink-0 items-center justify-center gap-2 rounded-full bg-transparent ps-3 pe-2.5 text-sm font-medium text-foreground no-highlight outline-none select-none [transition:transform_250ms_var(--ease-smooth),scale_250ms_var(--ease-smooth),background-color_100ms_var(--ease-out),box-shadow_100ms_var(--ease-out)] focus-visible:focus-ring active:scale-[0.98] disabled:status-disabled motion-reduce:transition-none",
        !(variant === "split" && !inFooter) &&
          "hover:bg-default active:bg-default",
        // A lone glyph sits in a square: (height − 16px) / 2 on each side.
        "has-[>[data-slot=mic-selector-mute-icon]:only-child]:px-[calc((var(--mic-selector-height,36px)-16px)/2)]",
        inFooter && "my-0.5",
        variant === "split" &&
          !inFooter &&
          "rounded-e-none hover:bg-default-hover active:bg-default-hover",
        className,
      )}
      {...props}
      // Last, so a `TooltipTrigger` rendering this button keeps the slot the
      // pill's divider and the footer's padding select on.
      data-slot="mic-selector-mute-button"
    >
      {children ?? <MicSelectorMuteIcon />}
    </button>
  );
}

function MicSelectorMuteIcon({
  className,
  children,
  ...props
}: ComponentProps<"span">) {
  const { muted, silent } = useMicSelectorContext();
  return (
    <span
      aria-hidden="true"
      data-slot="mic-selector-mute-icon"
      data-muted={muted || undefined}
      data-silent={silent || undefined}
      className={cn(
        "grid size-4 shrink-0 place-items-center data-silent:text-muted-foreground [&_svg]:size-4",
        className,
      )}
      {...props}
    >
      {children ?? (
        <>
          <MicIcon
            data-hidden={silent || undefined}
            className="mic-selector-mute-glyph"
          />
          <MicOffIcon
            data-hidden={!silent || undefined}
            className="mic-selector-mute-glyph"
          />
        </>
      )}
    </span>
  );
}

// HeroUI's small visualizer draws one level across five bars, tallest in the
// middle.
const WAVEFORM_PROFILE = [0.5, 0.79, 1, 0.79, 0.5] as const;

function MicSelectorWaveform({ className, ...props }: ComponentProps<"span">) {
  const { stream, level, silent } = useMicSelectorContext();
  const barsRef = useRef<HTMLSpanElement>(null);
  const drawing = stream !== null && !silent;
  const live = drawing || (level !== undefined && !silent);

  useAudioLevels(
    drawing ? stream : null,
    (levels) => {
      const bars = barsRef.current?.children;
      if (!bars) return;
      const value = toMeterLevel(levels[0] ?? 0);
      for (let index = 0; index < bars.length; index++) {
        (bars[index] as HTMLElement).style.setProperty(
          "--mic-selector-wave",
          (value * (WAVEFORM_PROFILE[index] ?? 0)).toFixed(3),
        );
      }
    },
    { smoothing: 0.6 },
  );

  // Rest flat once the stream stops.
  useEffect(() => {
    if (drawing) return;
    const bars = barsRef.current?.children;
    if (!bars) return;
    for (const bar of bars) {
      (bar as HTMLElement).style.removeProperty("--mic-selector-wave");
    }
  }, [drawing]);

  return (
    <span
      aria-hidden="true"
      data-slot="mic-selector-waveform"
      data-state={live ? "listening" : "idle"}
      data-silent={silent || undefined}
      data-live={live || undefined}
      data-drawing={drawing || undefined}
      className={className}
      {...props}
    >
      <span ref={barsRef} data-slot="mic-selector-waveform-bars">
        {WAVEFORM_PROFILE.map((weight, index) => (
          <span
            // biome-ignore lint/suspicious/noArrayIndexKey: fixed bars
            key={index}
            data-slot="mic-selector-waveform-bar"
            style={
              level !== undefined && !drawing && !silent
                ? ({
                    "--mic-selector-wave": (level * weight).toFixed(3),
                  } as CSSProperties)
                : undefined
            }
          />
        ))}
      </span>
    </span>
  );
}

/* -- Trigger --------------------------------------------------------------- */

const triggerVariants = cva(
  "group/mic-selector-trigger relative flex min-w-0 items-center gap-1.5 text-sm whitespace-nowrap text-foreground no-highlight outline-none select-none [transition:background-color_150ms_var(--ease-smooth),box-shadow_150ms_var(--ease-out)] focus-visible:focus-ring motion-reduce:transition-none [&>svg]:size-4 [&>svg]:shrink-0",
  {
    variants: {
      variant: {
        split:
          "h-9 rounded-full bg-transparent px-3 hover:bg-default-hover [[data-slot=mic-selector-mute-button]+&]:rounded-s-none [[data-slot=mic-selector-mute-button]+&]:before:absolute [[data-slot=mic-selector-mute-button]+&]:before:inset-y-0 [[data-slot=mic-selector-mute-button]+&]:before:start-0 [[data-slot=mic-selector-mute-button]+&]:before:my-auto [[data-slot=mic-selector-mute-button]+&]:before:h-5 [[data-slot=mic-selector-mute-button]+&]:before:w-px [[data-slot=mic-selector-mute-button]+&]:before:bg-foreground/12",
        select:
          "min-h-9 w-full rounded-field bg-fill py-2 ps-3 pe-7 hover:bg-fill-hover focus-visible:bg-fill [&>svg]:text-muted-foreground",
        icon: "size-8 justify-center rounded-full bg-default p-0 hover:bg-default-hover [&>svg]:text-foreground",
      },
    },
  },
);

/** Opens the popover. Holds a `MicSelectorValue` (and an icon in the `select` and `icon` variants); draws its own chevron. */
function MicSelectorTrigger({
  className,
  children,
  onKeyDown,
  onPointerDown,
  ...props
}: SelectPrimitive.Trigger.Props) {
  const { variant, keyboardOpenRef, descriptionId, hasDescription } =
    useMicSelectorContext();
  const t = useTranslations("ui.micSelector");
  return (
    <SelectPrimitive.Trigger
      // A `MicSelectorLabel` wins over it.
      aria-label={t("microphone")}
      data-slot="mic-selector-trigger"
      aria-describedby={hasDescription ? descriptionId : undefined}
      onKeyDown={(event) => {
        keyboardOpenRef.current = true;
        onKeyDown?.(event);
      }}
      onPointerDown={(event) => {
        keyboardOpenRef.current = false;
        onPointerDown?.(event);
      }}
      className={cn(triggerVariants({ variant }), className)}
      {...props}
    >
      {children}
      {variant !== "icon" && (
        <ChevronDownIcon
          aria-hidden="true"
          data-slot="mic-selector-trigger-indicator"
          className={cn(
            "size-4 shrink-0 text-muted-foreground transition-[rotate] duration-150 ease-out-quint group-data-popup-open/mic-selector-trigger:rotate-180 motion-reduce:transition-none",
            variant === "select" && "absolute inset-y-0 end-2 my-auto",
          )}
        />
      )}
    </SelectPrimitive.Trigger>
  );
}

/** The picked device's name, or the placeholder until the microphone is ready. */
function MicSelectorValue({
  placeholder,
  className,
  ...props
}: Omit<ComponentProps<"span">, "children"> & {
  /** Shown in place of the name until the microphone is ready. */
  placeholder?: ReactNode;
}) {
  const { variant, device, shownStatus } = useMicSelectorContext();
  const showsDevice = shownStatus === "ready" && device !== null;
  return (
    <span
      data-slot="mic-selector-value"
      data-placeholder={!showsDevice || undefined}
      className={cn(
        "min-w-0 truncate text-start text-sm",
        variant === "split" && "max-w-40 flex-[0_1_auto] font-medium",
        variant === "select" && "flex-1 font-normal",
        variant === "icon" && "sr-only",
        shownStatus === "empty" && "text-muted-foreground",
        className,
      )}
      {...props}
    >
      {showsDevice ? device.label : placeholder}
    </span>
  );
}

/** The field's label in the `select` variant. */
function MicSelectorLabel({
  className,
  ...props
}: SelectPrimitive.Label.Props) {
  return (
    <SelectPrimitive.Label
      data-slot="mic-selector-label"
      className={cn(
        "w-fit text-sm font-medium text-foreground select-none",
        className,
      )}
      {...props}
    />
  );
}

/** The field's muted help line in the `select` variant; describes the trigger. */
function MicSelectorDescription({
  className,
  ...props
}: ComponentProps<"span">) {
  const { descriptionId, setHasDescription } = useMicSelectorContext();
  useEffect(() => {
    setHasDescription(true);
    return () => setHasDescription(false);
  }, [setHasDescription]);
  return (
    <span
      id={descriptionId}
      data-slot="mic-selector-description"
      className={cn("text-xs text-muted-foreground", className)}
      {...props}
    />
  );
}

/* -- Popover --------------------------------------------------------------- */

const colorClassName: Record<MicSelectorColor, string> = {
  accent: "[--mic-selector-emphasis:var(--color-primary)]",
  default: "[--mic-selector-emphasis:var(--color-foreground)]",
  current: "[--mic-selector-emphasis:var(--mic-selector-current,currentColor)]",
};

const NAVIGATION_KEYS = [
  "ArrowUp",
  "ArrowDown",
  "Home",
  "End",
  "PageUp",
  "PageDown",
];

function MicSelectorPopover({
  className,
  side = "bottom",
  align = "start",
  sideOffset = 8,
  alignOffset = 0,
  children,
  onKeyDownCapture,
  onPointerMove,
  ...props
}: SelectPrimitive.Popup.Props & {
  side?: "top" | "bottom";
  align?: "start" | "center" | "end";
  sideOffset?: number;
  alignOffset?: number;
}) {
  const {
    variant,
    color,
    status,
    changed,
    open,
    rootRef,
    popupRef,
    keyboardOpenRef,
  } = useMicSelectorContext();

  // Opened from the keyboard, the highlighted row shows its focus ring;
  // "current" ink follows the root's text color.
  useEffect(() => {
    const popup = popupRef.current;
    const root = rootRef.current;
    if (!open || !popup || !root) return;
    popup.style.setProperty(
      "--mic-selector-current",
      getComputedStyle(root).color,
    );
    if (keyboardOpenRef.current) popup.dataset.keyboardNav = "";
    else delete popup.dataset.keyboardNav;
  }, [open, popupRef, rootRef, keyboardOpenRef]);

  return (
    <SelectPrimitive.Portal>
      <SelectPrimitive.Positioner
        anchor={variant === "split" ? rootRef : undefined}
        side={side}
        align={align}
        sideOffset={sideOffset}
        alignOffset={alignOffset}
        alignItemWithTrigger={false}
        collisionPadding={8}
        className="isolate z-50"
      >
        <SelectPrimitive.Popup
          ref={popupRef}
          data-slot="mic-selector-popover"
          data-status={status}
          data-color={color}
          data-changed={changed || undefined}
          onKeyDownCapture={(event) => {
            onKeyDownCapture?.(event);
            if (NAVIGATION_KEYS.includes(event.key)) {
              event.currentTarget.dataset.keyboardNav = "";
            } else if (event.key === "Tab") {
              // Focus leaves the rows for the footer or a status action.
              delete event.currentTarget.dataset.keyboardNav;
            }
          }}
          onPointerMove={(event) => {
            onPointerMove?.(event);
            if (event.pointerType !== "touch") {
              delete event.currentTarget.dataset.keyboardNav;
            }
          }}
          className={cn(
            "relative flex max-h-(--available-height) w-80 max-w-[calc(100vw-1rem)] min-w-0 flex-col rounded-2xl bg-overlay p-1.5 text-sm text-overlay-foreground shadow-overlay outline-none motion-listbox [--mic-selector-height:36px]",
            colorClassName[color],
            className,
          )}
          {...props}
        >
          {children}
        </SelectPrimitive.Popup>
      </SelectPrimitive.Positioner>
    </SelectPrimitive.Portal>
  );
}

/* -- Status ---------------------------------------------------------------- */

interface MicSelectorStatusContextValue {
  titleId: string;
  descriptionId: string;
  shown: boolean;
}

const MicSelectorStatusContext =
  createContext<MicSelectorStatusContextValue | null>(null);

/** A screen in place of the list, shown only while the state matches. Compose it from the icon, title, description and action parts. */
function MicSelectorStatus({
  status: statuses,
  className,
  ...props
}: ComponentProps<"div"> & {
  /** The states it shows for (every state but "ready" by default). */
  status?: MicSelectorShownState | readonly MicSelectorShownState[];
}) {
  const { shownStatus, isPending } = useMicSelectorContext();
  const titleId = useId();
  const descriptionId = useId();
  const matches =
    statuses === undefined
      ? NOT_READY
      : typeof statuses === "string"
        ? [statuses]
        : statuses;
  const shown = matches.includes(shownStatus);
  return (
    <MicSelectorStatusContext value={{ titleId, descriptionId, shown }}>
      <div
        role="group"
        aria-labelledby={titleId}
        aria-describedby={descriptionId}
        data-slot="mic-selector-status"
        data-status={shownStatus}
        data-pending={isPending || undefined}
        data-hidden={!shown || undefined}
        inert={!shown}
        className={cn(
          "flex flex-col items-center gap-1 px-4 pt-5 pb-4 text-center mic-selector-swap data-hidden:hidden",
          className,
        )}
        {...props}
      />
    </MicSelectorStatusContext>
  );
}

/** The screen's 40px tile; red while blocked or failed. Put an icon inside. */
function MicSelectorStatusIcon({
  className,
  ...props
}: ComponentProps<"span">) {
  const { shownStatus } = useMicSelectorContext();
  return (
    <span
      aria-hidden="true"
      data-slot="mic-selector-status-icon"
      data-status={shownStatus}
      className={cn(
        "mb-2 inline-flex size-10 shrink-0 items-center justify-center rounded-[calc(var(--radius-2xl)-var(--spacing)*1.5)] bg-default text-foreground data-[status=denied]:bg-danger-soft data-[status=denied]:text-danger data-[status=unavailable]:bg-danger-soft data-[status=unavailable]:text-danger data-[status=unsupported]:bg-danger-soft data-[status=unsupported]:text-danger [&_svg]:size-5 [&_svg]:shrink-0",
        className,
      )}
      {...props}
    />
  );
}

function useStatusIds() {
  const context = use(MicSelectorStatusContext);
  if (!context) {
    throw new Error("Status parts must be used inside <MicSelectorStatus>.");
  }
  return context;
}

function MicSelectorStatusTitle({
  className,
  ...props
}: ComponentProps<"div">) {
  const { titleId } = useStatusIds();
  return (
    <div
      id={titleId}
      data-slot="mic-selector-status-title"
      className={cn(
        "text-sm font-medium text-balance text-foreground",
        className,
      )}
      {...props}
    />
  );
}

function MicSelectorStatusDescription({
  className,
  ...props
}: ComponentProps<"div">) {
  const { descriptionId } = useStatusIds();
  return (
    <div
      id={descriptionId}
      data-slot="mic-selector-status-description"
      className={cn("text-sm text-pretty text-muted-foreground", className)}
      {...props}
    />
  );
}

const primaryActionClassName: Record<MicSelectorColor, string> = {
  accent: "",
  default: "",
  current:
    "bg-(--mic-selector-current,currentColor) text-background hover:bg-[color-mix(in_oklab,var(--mic-selector-current,currentColor)_88%,var(--background))] active:bg-[color-mix(in_oklab,var(--mic-selector-current,currentColor)_88%,var(--background))]",
};

function MicSelectorStatusAction({
  variant,
  size = "sm",
  className,
  children,
  onClick,
  ...props
}: ComponentProps<typeof Button>) {
  const { color, shownStatus, isPending, request, refresh, open, popupRef } =
    useMicSelectorContext();
  const { titleId, descriptionId, shown } = useStatusIds();
  const ref = useRef<HTMLButtonElement>(null);

  // When the list gives way to this block, focus moves to its action, unless
  // focus was put somewhere outside the popover.
  useEffect(() => {
    if (!shown || !open) return;
    const frame = requestAnimationFrame(() => {
      const popup = popupRef.current;
      const active = document.activeElement;
      if (
        popup &&
        (active === document.body ||
          active === popup ||
          (active !== null && popup.contains(active)))
      ) {
        ref.current?.focus({ preventScroll: true });
      }
    });
    return () => cancelAnimationFrame(frame);
  }, [shown, open, popupRef]);

  const primary = shownStatus === "prompt" || shownStatus === "denied";
  const resolvedVariant =
    variant ??
    (primary ? (color === "default" ? "tertiary" : "default") : "secondary");
  return (
    <Button
      ref={ref}
      data-slot="mic-selector-status-action"
      data-pending={isPending || undefined}
      aria-describedby={`${titleId} ${descriptionId}`}
      aria-disabled={isPending || undefined}
      variant={resolvedVariant}
      size={size}
      onClick={(event) => {
        onClick?.(event);
        if (event.defaultPrevented || isPending) return;
        if (shownStatus === "empty") refresh();
        else request();
      }}
      className={cn(
        "mt-3 aria-disabled:opacity-100",
        variant === undefined && primary && primaryActionClassName[color],
        className,
      )}
      {...props}
    >
      {isPending && <Spinner size="sm" color="current" aria-hidden="true" />}
      {children}
    </Button>
  );
}

/* -- List ------------------------------------------------------------------ */

interface MicSelectorItemContextValue {
  device: MicSelectorDevice | undefined;
  setDescriptions: (update: (ids: string[]) => string[]) => void;
}

const MicSelectorItemContext =
  createContext<MicSelectorItemContextValue | null>(null);

function useListHidden() {
  const { shownStatus, devices } = useMicSelectorContext();
  return shownStatus !== "ready" || devices.length === 0;
}

/** The list's heading, which also names it. */
function MicSelectorListHeader({ className, ...props }: ComponentProps<"div">) {
  const { listHeaderId, setHasListHeader } = useMicSelectorContext();
  const hidden = useListHidden();
  useEffect(() => {
    setHasListHeader(true);
    return () => setHasListHeader(false);
  }, [setHasListHeader]);
  return (
    <div
      id={listHeaderId}
      data-slot="mic-selector-list-header"
      data-hidden={hidden || undefined}
      className={cn(
        "px-2 pt-1.5 pb-0.5 text-xs font-medium text-muted-foreground mic-selector-swap data-hidden:hidden",
        className,
      )}
      {...props}
    />
  );
}

/** The device rows, shown once the microphone is ready. Pass a function to render a row per device. */
function MicSelectorList({
  className,
  children,
  ...props
}: Omit<SelectPrimitive.List.Props, "children"> & {
  children?: ReactNode | ((device: MicSelectorDevice) => ReactNode);
}) {
  const { devices, listHeaderId, hasListHeader } = useMicSelectorContext();
  const hidden = useListHidden();
  return (
    <SelectPrimitive.List
      aria-labelledby={hasListHeader ? listHeaderId : undefined}
      data-slot="mic-selector-list"
      data-hidden={hidden || undefined}
      className={cn(
        "flex max-h-[calc(var(--spacing)*9*7.5)] flex-col gap-1 overflow-x-hidden overflow-y-auto overscroll-contain p-1 outline-none scrollbar-thin mic-selector-swap mic-selector-scroll-fade data-hidden:hidden",
        className,
      )}
      {...props}
    >
      {!hidden &&
        (typeof children === "function" ? devices.map(children) : children)}
    </SelectPrimitive.List>
  );
}

/** A device row. `value` is the device's id; the row reads that device for its default and disconnected state and draws its own check. */
function MicSelectorItem({
  value,
  label,
  disabled,
  className,
  children,
  ...props
}: Omit<SelectPrimitive.Item.Props, "value"> & { value: string }) {
  const { devices } = useMicSelectorContext();
  const device = devices.find((item) => item.id === value);
  const [descriptions, setDescriptions] = useState<string[]>([]);
  return (
    <MicSelectorItemContext value={{ device, setDescriptions }}>
      <SelectPrimitive.Item
        value={value}
        label={label ?? device?.label}
        disabled={disabled ?? device?.isDisconnected}
        data-slot="mic-selector-item"
        data-default={device?.isDefault || undefined}
        data-disconnected={device?.isDisconnected || undefined}
        aria-describedby={
          descriptions.length > 0 ? descriptions.join(" ") : undefined
        }
        className={cn(
          "group/mic-selector-item relative flex h-9 min-h-9 w-full shrink-0 cursor-pointer items-center gap-2.5 rounded-[calc(var(--radius-2xl)-var(--spacing)*1.5)] px-2 text-sm outline-none select-none no-highlight [transition:scale_250ms_var(--ease-out-quart),box-shadow_150ms_var(--ease-out)] hover:bg-default active:scale-[0.98] data-disabled:cursor-default data-disabled:hover:bg-transparent data-disabled:active:scale-100 motion-reduce:transition-none in-data-keyboard-nav:data-[highlighted]:bg-default in-data-keyboard-nav:data-[highlighted]:inset-ring-2 in-data-keyboard-nav:data-[highlighted]:inset-ring-focus",
          className,
        )}
        {...props}
      >
        {children}
        <CheckIcon
          aria-hidden="true"
          data-slot="mic-selector-item-indicator"
          className="size-4 shrink-0 text-(--mic-selector-emphasis) opacity-0 group-data-[selected]/mic-selector-item:opacity-100"
        />
      </SelectPrimitive.Item>
    </MicSelectorItemContext>
  );
}

/** The device's name; bold when picked, muted when disconnected. */
function MicSelectorItemLabel({ className, ...props }: ComponentProps<"span">) {
  return (
    <span
      data-slot="mic-selector-item-label"
      className={cn(
        "min-w-0 flex-1 truncate text-sm leading-5 text-foreground group-data-[selected]/mic-selector-item:font-medium group-data-disconnected/mic-selector-item:text-muted-foreground",
        className,
      )}
      {...props}
    />
  );
}

// A chip or note describes its row to screen readers.
function useItemDescription() {
  const item = use(MicSelectorItemContext);
  const id = useId();
  const setDescriptions = item?.setDescriptions;
  useEffect(() => {
    if (!setDescriptions) return;
    setDescriptions((ids) => [...ids, id]);
    return () => setDescriptions((ids) => ids.filter((other) => other !== id));
  }, [setDescriptions, id]);
  return id;
}

/** A pill after the name, such as "Default" on the system default. */
function MicSelectorItemChip({ className, ...props }: ComponentProps<"span">) {
  const id = useItemDescription();
  return (
    <span
      id={id}
      data-slot="mic-selector-item-chip"
      className={cn(
        "inline-flex h-5 shrink-0 items-center rounded-full bg-default px-1.5 text-xs leading-4 font-medium text-muted-foreground group-hover/mic-selector-item:bg-overlay in-data-keyboard-nav:group-data-[highlighted]/mic-selector-item:bg-overlay",
        className,
      )}
      {...props}
    />
  );
}

/** A plain muted note after the name, such as "Disconnected". */
function MicSelectorItemNote({ className, ...props }: ComponentProps<"span">) {
  const id = useItemDescription();
  return (
    <span
      id={id}
      data-slot="mic-selector-item-note"
      className={cn(
        "shrink-0 text-xs leading-4 text-muted-foreground",
        className,
      )}
      {...props}
    />
  );
}

const KIND_ICONS: Record<MicSelectorDeviceKind, typeof MicIcon> = {
  microphone: MicIcon,
  headset: HeadphonesIcon,
  usb: UsbIcon,
};

/** The row's icon, drawn from the device's kind. Pass an icon as children to replace it. */
function MicSelectorItemIcon({
  className,
  children,
  ...props
}: ComponentProps<"span">) {
  const device = use(MicSelectorItemContext)?.device;
  const kind = device?.kind ?? inferKind(device?.label ?? "");
  const Icon = KIND_ICONS[kind];
  return (
    <span
      aria-hidden="true"
      data-slot="mic-selector-item-icon"
      data-kind={kind}
      className={cn(
        "inline-flex size-4 shrink-0 items-center justify-center text-muted-foreground [&_svg]:size-4",
        className,
      )}
      {...props}
    >
      {children ?? <Icon />}
    </span>
  );
}

/* -- Footer and meter ------------------------------------------------------ */

function MicSelectorFooter({ className, ...props }: ComponentProps<"div">) {
  const hidden = useListHidden();
  return (
    <MicSelectorFooterContext value={true}>
      <div
        data-slot="mic-selector-footer"
        data-hidden={hidden || undefined}
        className={cn(
          "mt-1.5 flex items-start gap-2 border-t border-separator px-3 pt-1.5 [--mic-selector-height:32px] mic-selector-swap data-hidden:hidden has-[>[data-slot=mic-selector-mute-button]:last-child]:pe-1",
          className,
        )}
        {...props}
      />
    </MicSelectorFooterContext>
  );
}

const percentFormats = new Map<Locale, Intl.NumberFormat>();

// "40%" in the locale's digits ("৪০%" in `bn`).
function percentFormatFor(locale: Locale): Intl.NumberFormat {
  let format = percentFormats.get(locale);
  if (!format) {
    format = new Intl.NumberFormat(intlLocale(locale), { style: "percent" });
    percentFormats.set(locale, format);
  }
  return format;
}

function MicSelectorLevelMeter({
  segmentCount = 16,
  label,
  clippingLabel,
  clippingHint,
  mutedValueText,
  className,
  style,
  ...props
}: ComponentProps<"div"> & {
  /** How many capsules to draw. */
  segmentCount?: number;
  /** The heading, which also names the meter. */
  label?: ReactNode;
  /** Shown in the heading's place while the input clips. */
  clippingLabel?: ReactNode;
  /** Your advice, shown under the row while clipping. */
  clippingHint?: ReactNode;
  /** What the meter's value reads as while muted. */
  mutedValueText?: string;
}) {
  const { meterStream, level, muted, shownStatus, setMeterCount } =
    useMicSelectorContext();
  const t = useTranslations("ui.micSelector");
  const percentFormat = percentFormatFor(useLocale());
  const meterRef = useRef<HTMLDivElement>(null);
  const segmentsRef = useRef<HTMLDivElement>(null);
  const labelId = useId();
  const state = useRef({ value: 0, step: 0, clipUntil: 0, spoken: 0 });
  const reducedMotion = useRef(false);
  const live =
    shownStatus === "ready" && (meterStream !== null || level !== undefined);

  // Placing a meter lets the open list preview the picked device.
  useEffect(() => {
    setMeterCount((count) => count + 1);
    return () => setMeterCount((count) => count - 1);
  }, [setMeterCount]);

  useEffect(() => {
    const query = window.matchMedia("(prefers-reduced-motion: reduce)");
    const update = () => {
      reducedMotion.current = query.matches;
    };
    update();
    query.addEventListener("change", update);
    return () => query.removeEventListener("change", update);
  }, []);

  useAudioLevels(
    muted ? null : meterStream,
    (levels) => {
      const meter = meterRef.current;
      const segments = segmentsRef.current;
      if (!meter || !segments) return;
      const now = performance.now();
      const target = toMeterLevel(levels[0] ?? 0);
      const current = state.current;
      if (reducedMotion.current) {
        // Ten steps a second, no easing; clipping shows only for its step.
        if (now - current.step < 100) return;
        current.step = now;
        current.value = target;
        current.clipUntil = target >= 0.98 ? now + 100 : 0;
      } else {
        // Fast attack, slow release, like a hardware meter.
        current.value +=
          (target - current.value) * (target > current.value ? 0.5 : 0.12);
        if (target >= 0.98) current.clipUntil = now + 400;
      }
      meter.style.setProperty("--mic-selector-level", current.value.toFixed(3));
      meter.toggleAttribute("data-clipping", now < current.clipUntil);
      // Spoken at most four times a second, in tens of percent.
      if (now - current.spoken >= 250) {
        current.spoken = now;
        const percent = Math.round(current.value * 10) * 10;
        segments.setAttribute("aria-valuenow", String(percent));
        segments.setAttribute(
          "aria-valuetext",
          percentFormat.format(percent / 100),
        );
      }
    },
    { bands: 1, smoothing: 0.5 },
  );

  // Back to rest when the stream ends or mutes.
  useEffect(() => {
    if (meterStream !== null && !muted) return;
    state.current.value = 0;
    meterRef.current?.style.removeProperty("--mic-selector-level");
    meterRef.current?.removeAttribute("data-clipping");
  }, [meterStream, muted]);

  const staticLevel =
    meterStream === null && level !== undefined
      ? Math.min(1, Math.max(0, level))
      : undefined;
  const staticPercent =
    staticLevel === undefined ? 0 : Math.round(staticLevel * 10) * 10;

  return (
    <div
      ref={meterRef}
      data-slot="mic-selector-meter"
      data-live={live || undefined}
      data-muted={muted || undefined}
      data-clipping={
        staticLevel !== undefined && staticLevel >= 0.98 ? "" : undefined
      }
      className={cn(
        "grid min-w-0 flex-1 grid-cols-[minmax(0,1fr)_auto] grid-rows-[calc(var(--spacing)*9)] items-center gap-x-3",
        className,
      )}
      style={
        {
          ...(staticLevel !== undefined && {
            "--mic-selector-level": staticLevel,
          }),
          "--mic-selector-segments": segmentCount,
          ...style,
        } as CSSProperties
      }
      {...props}
    >
      <div
        data-slot="mic-selector-meter-header"
        className="grid min-w-0 items-center"
      >
        <span
          id={labelId}
          data-slot="mic-selector-meter-label"
          className="col-start-1 row-start-1 min-w-0 truncate text-xs leading-4 font-medium text-muted-foreground mic-selector-meter-swap in-[[data-slot=mic-selector-meter][data-clipping][data-live]]:invisible in-[[data-slot=mic-selector-meter][data-clipping][data-live]]:opacity-0"
        >
          {label === undefined ? t("inputLevel") : label}
        </span>
        <span
          aria-hidden="true"
          data-slot="mic-selector-meter-clipping"
          className="invisible col-start-1 row-start-1 flex min-w-0 items-center gap-1 truncate text-xs leading-4 font-medium text-foreground opacity-0 mic-selector-meter-swap in-[[data-slot=mic-selector-meter][data-clipping][data-live]]:visible in-[[data-slot=mic-selector-meter][data-clipping][data-live]]:opacity-100"
        >
          <TriangleAlertIcon className="size-3.5 shrink-0 text-warning" />
          {clippingLabel === undefined ? t("clipping") : clippingLabel}
        </span>
      </div>
      <div
        ref={segmentsRef}
        role="meter"
        aria-labelledby={labelId}
        aria-valuemin={0}
        aria-valuemax={100}
        aria-valuenow={muted ? 0 : staticPercent}
        aria-valuetext={
          muted
            ? (mutedValueText ?? t("muted"))
            : percentFormat.format(staticPercent / 100)
        }
        data-slot="mic-selector-meter-segments"
        className="flex h-3.5 items-center gap-0.5 transition-opacity duration-150 ease-out-quint in-[[data-slot=mic-selector-meter][data-muted]]:opacity-(--disabled-opacity) motion-reduce:transition-none"
      >
        {Array.from({ length: segmentCount }, (_, index) => (
          <span
            // biome-ignore lint/suspicious/noArrayIndexKey: fixed capsules
            key={index}
            aria-hidden="true"
            data-slot="mic-selector-meter-segment"
            style={{ "--mic-selector-segment-index": index } as CSSProperties}
          />
        ))}
      </div>
      {clippingHint !== undefined && (
        <div
          data-slot="mic-selector-meter-hint"
          className="col-span-full hidden pb-1 text-xs leading-4 text-muted-foreground in-[[data-slot=mic-selector-meter][data-clipping][data-live]]:block"
        >
          {clippingHint}
        </div>
      )}
    </div>
  );
}

export {
  MicSelector,
  type MicSelectorAnnouncement,
  MicSelectorDescription,
  type MicSelectorDevice,
  type MicSelectorDeviceKind,
  MicSelectorFooter,
  MicSelectorItem,
  MicSelectorItemChip,
  MicSelectorItemIcon,
  MicSelectorItemLabel,
  MicSelectorItemNote,
  MicSelectorLabel,
  MicSelectorLevelMeter,
  MicSelectorList,
  MicSelectorListHeader,
  MicSelectorMuteButton,
  MicSelectorMuteIcon,
  MicSelectorPopover,
  type MicSelectorState,
  MicSelectorStatus,
  MicSelectorStatusAction,
  MicSelectorStatusDescription,
  MicSelectorStatusIcon,
  MicSelectorStatusTitle,
  MicSelectorTrigger,
  MicSelectorValue,
  MicSelectorWaveform,
  useMicSelector,
};
