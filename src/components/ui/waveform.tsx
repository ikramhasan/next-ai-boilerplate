"use client";

import { cn } from "cn";
import { useLocale, useTranslations } from "next-intl";
import {
  type ChangeEvent,
  type ComponentProps,
  type CSSProperties,
  createContext,
  type KeyboardEvent,
  type PointerEvent,
  use,
  useEffect,
  useId,
  useRef,
  useState,
} from "react";
import { useAudioLevels } from "@/hooks/use-audio-levels";
import { intlLocale, type Locale } from "@/i18n/config";
import { resamplePeaks } from "@/lib/audio-peaks";

// HeroUI Pro Waveform: a row of 3px bars with 3px gaps, as many as fit, for a
// live microphone (`stream`) or a recorded clip (`variant="static"` + peaks).
// Heights are 24/32/40px (sm/md/lg) with 20/28/34px tallest bars; a bar is
// drawn full height and clipped (`clip-path`) to its level, so levels animate
// without layout. Unplayed bars are 22% foreground, played bars and the
// playhead the emphasis ink (primary, foreground, or currentColor), resting
// dots 20% foreground. Live bars mirror the voice bands out from the centre
// and fade 20px at both ends; levels are written to the DOM every frame, not
// to state. Processing sends a 13px crest across the dots (1.2s, sine
// in-out). Static waveforms are a slider: a 2px playhead line (half width,
// 89% tall at rest, grows on hover and to full while scrubbing) with an 8px
// handle and a time badge, a hover preview (32% foreground) of the seek a
// click would make, and arrow keys (5s), Page Up/Down (a tenth), Home/End.
// The CSS (tokens, states, motion) is the `waveform.tsx` block in
// `globals.css`. Decode peaks with `getAudioPeaks` from `@/lib/audio-peaks`.

type WaveformVariant = "live" | "static";
type WaveformState =
  | "idle"
  | "listening"
  | "processing"
  | "muted"
  | "playing"
  | "scrubbing";

interface WaveformOwnProps {
  /** Live microphone input or a recorded clip. */
  variant?: WaveformVariant;
  /** Overrides the state derived from the stream, duration, and drag. */
  state?: WaveformState;
  /** Height: 24, 32, or 40px. */
  size?: "sm" | "md" | "lg";
  /**
   * Ink for played bars, the playhead, and the processing crest. `current`
   * takes every ink, unplayed bars too, from the text color.
   */
  color?: "accent" | "default" | "current";
  /** Number of bars. Defaults to as many as fit. */
  barCount?: number;
  /** Microphone stream to draw. You stop its tracks. Live only. */
  stream?: MediaStream | null;
  /** Clip length in seconds. Static only. */
  duration?: number;
  /** Position in seconds when controlled. Static only. */
  value?: number;
  /** Start position in seconds when uncontrolled. Static only. */
  defaultValue?: number;
  /** Called while seeking. Static only. */
  onChange?: (value: number) => void;
  /** Called once when a seek ends. Static only. */
  onChangeEnd?: (value: number) => void;
  /** Playhead runs on its own between `value` updates. Static only. */
  playing?: boolean;
  /** Speed while `playing`, as on a media element. Static only. */
  playbackRate?: number;
  /** Draws dimmed dots and stops seeking. */
  disabled?: boolean;
}

type WaveformProps = WaveformOwnProps &
  Omit<ComponentProps<"div">, "onChange" | "defaultValue" | "color">;

/**
 * Props a parent component (an audio player, a speech input) supplies to a
 * `Waveform` placed inside it. A Waveform with neither `variant` nor `stream`
 * takes these, under its own props; its `className` and `style` merge.
 */
const WaveformParentContext = createContext<Partial<WaveformProps> | null>(
  null,
);

interface WaveformContextValue {
  variant: WaveformVariant;
  state: WaveformState;
  stream: MediaStream | null;
  disabled: boolean;
  barCount: number | undefined;
  count: number | null;
  setMeasuredCount: (count: number) => void;
  progress: number;
  label: string;
  rootId: string;
  input: ComponentProps<"input">;
  dragging: boolean;
}

const WaveformContext = createContext<WaveformContextValue | null>(null);

function useWaveform(part: string) {
  const context = use(WaveformContext);
  if (!context) {
    throw new Error(`${part} must be used inside <Waveform>`);
  }
  return context;
}

const clamp = (value: number, min: number, max: number) =>
  Math.min(max, Math.max(min, value));

type ClockDigits = { plain: Intl.NumberFormat; padded: Intl.NumberFormat };

const clockDigitsByLocale = new Map<Locale, ClockDigits>();

// The locale's digits (Bengali ০-৯ in `bn`), without grouping.
function clockDigits(locale: Locale): ClockDigits {
  let digits = clockDigitsByLocale.get(locale);
  if (!digits) {
    const tag = intlLocale(locale);
    digits = {
      plain: new Intl.NumberFormat(tag, { useGrouping: false }),
      padded: new Intl.NumberFormat(tag, {
        useGrouping: false,
        minimumIntegerDigits: 2,
      }),
    };
    clockDigitsByLocale.set(locale, digits);
  }
  return digits;
}

/** Seconds as `0:42`, or `1:02:03` from an hour, in the locale's digits. */
function formatTime(seconds: number, locale: Locale) {
  const { plain, padded } = clockDigits(locale);
  const whole = Math.max(0, Math.floor(Number.isFinite(seconds) ? seconds : 0));
  const hours = Math.floor(whole / 3600);
  const minutes = Math.floor((whole % 3600) / 60);
  const rest = padded.format(whole % 60);
  return hours > 0
    ? `${plain.format(hours)}:${padded.format(minutes)}:${rest}`
    : `${plain.format(minutes)}:${rest}`;
}

// The parts whose own `--waveform-progress` (registered, not inherited) the
// playhead loop writes, and those that follow the hovered position.
const PROGRESS_PARTS =
  '[data-slot="waveform-played"], [data-slot="waveform-played-row"], [data-slot="waveform-playhead"]';
const HOVER_PARTS =
  '[data-slot="waveform-preview"], [data-slot="waveform-preview-row"], [data-slot="waveform-played-row"]';

function writeProgress(root: HTMLElement, progress: number) {
  root.style.setProperty("--waveform-progress", String(progress));
  for (const part of root.querySelectorAll<HTMLElement>(PROGRESS_PARTS)) {
    part.style.setProperty("--waveform-progress", String(progress));
  }
  root.toggleAttribute("data-at-edge", progress <= 0 || progress >= 1);
}

function mergeParentProps(
  parent: Partial<WaveformProps> | null,
  own: WaveformProps,
): WaveformProps {
  if (!parent || own.variant !== undefined || own.stream !== undefined) {
    return own;
  }
  const defined = Object.fromEntries(
    Object.entries(own).filter(([, value]) => value !== undefined),
  ) as WaveformProps;
  return {
    ...parent,
    ...defined,
    className: cn(parent.className, own.className),
    style: { ...parent.style, ...own.style },
  };
}

function Waveform(ownProps: WaveformProps) {
  const {
    variant = "live",
    state: stateProp,
    size = "md",
    color = "accent",
    barCount,
    stream = null,
    duration: durationProp = 0,
    value: valueProp,
    defaultValue = 0,
    onChange,
    onChangeEnd,
    playing = false,
    playbackRate = 1,
    disabled = false,
    children,
    className,
    style,
    id,
    "aria-label": ariaLabel,
    onPointerDown,
    onPointerMove,
    onPointerUp,
    onPointerCancel,
    onPointerEnter,
    onPointerLeave,
    ...props
  } = mergeParentProps(use(WaveformParentContext), ownProps);

  const t = useTranslations("ui.waveform");
  const locale = useLocale();
  const isStatic = variant === "static";
  const duration = Number.isFinite(durationProp)
    ? Math.max(0, durationProp)
    : 0;
  const generatedId = useId();
  const rootId = id ?? generatedId;
  const rootRef = useRef<HTMLDivElement>(null);
  const inputRef = useRef<HTMLInputElement>(null);

  const [measuredCount, setMeasuredCount] = useState<number | null>(null);
  const count = barCount ?? measuredCount;

  const [uncontrolledValue, setUncontrolledValue] = useState(defaultValue);
  const [scrubValue, setScrubValue] = useState<number | null>(null);
  const dragging = scrubValue !== null;
  const value = clamp(valueProp ?? uncontrolledValue, 0, duration);
  const shownValue = scrubValue ?? value;
  const progress = duration > 0 ? shownValue / duration : 0;
  const running = isStatic && playing && !dragging && duration > 0;

  const [hovering, setHovering] = useState(false);
  const [focusVisible, setFocusVisible] = useState(false);
  // The whole second the running playhead has reached, for the time badge.
  const [runningSecond, setRunningSecond] = useState<number | null>(null);

  const derivedState: WaveformState = isStatic
    ? dragging
      ? "scrubbing"
      : duration > 0
        ? "playing"
        : "idle"
    : stream
      ? "listening"
      : "idle";
  const state = stateProp ?? derivedState;

  // While playing, the playhead runs on from the last `value` at
  // `playbackRate`, written straight to the DOM every frame.
  useEffect(() => {
    const root = rootRef.current;
    if (!root || !isStatic) {
      return;
    }
    if (!running) {
      writeProgress(root, progress);
      return;
    }
    const start = performance.now();
    let second = -1;
    let frame = 0;
    const tick = (now: number) => {
      const current = Math.min(
        duration,
        value + ((now - start) / 1000) * playbackRate,
      );
      writeProgress(root, current / duration);
      if (Math.floor(current) !== second) {
        second = Math.floor(current);
        setRunningSecond(second);
      }
      frame = requestAnimationFrame(tick);
    };
    frame = requestAnimationFrame(tick);
    return () => {
      cancelAnimationFrame(frame);
      setRunningSecond(null);
    };
  }, [isStatic, running, progress, value, duration, playbackRate, count]);

  const seekable = isStatic && !disabled && duration > 0;

  const valueAt = (clientX: number) => {
    const root = rootRef.current;
    if (!root) {
      return 0;
    }
    const rect = root.getBoundingClientRect();
    const rtl = getComputedStyle(root).direction === "rtl";
    const offset = rtl ? rect.right - clientX : clientX - rect.left;
    return clamp(offset / Math.max(1, rect.width), 0, 1);
  };

  const writeHover = (fraction: number) => {
    for (const part of rootRef.current?.querySelectorAll<HTMLElement>(
      HOVER_PARTS,
    ) ?? []) {
      part.style.setProperty("--waveform-hover", String(fraction));
    }
  };

  const commit = (next: number) => {
    const clamped = clamp(next, 0, duration);
    setUncontrolledValue(clamped);
    onChange?.(clamped);
    onChangeEnd?.(clamped);
  };

  const handlePointerDown = (event: PointerEvent<HTMLDivElement>) => {
    onPointerDown?.(event);
    if (!seekable || event.button !== 0 || event.defaultPrevented) {
      return;
    }
    event.preventDefault();
    event.currentTarget.setPointerCapture(event.pointerId);
    inputRef.current?.focus({ preventScroll: true });
    const next = valueAt(event.clientX) * duration;
    setScrubValue(next);
    setUncontrolledValue(next);
    onChange?.(next);
  };

  const handlePointerMove = (event: PointerEvent<HTMLDivElement>) => {
    onPointerMove?.(event);
    if (!isStatic) {
      return;
    }
    const fraction = valueAt(event.clientX);
    if (event.pointerType === "mouse") {
      writeHover(fraction);
    }
    if (dragging) {
      const next = fraction * duration;
      setScrubValue(next);
      setUncontrolledValue(next);
      onChange?.(next);
    }
  };

  const endDrag = () => {
    if (scrubValue === null) {
      return;
    }
    setScrubValue(null);
    onChangeEnd?.(scrubValue);
  };

  const handleKeyDown = (event: KeyboardEvent<HTMLInputElement>) => {
    const rtl =
      rootRef.current !== null &&
      getComputedStyle(rootRef.current).direction === "rtl";
    const forward = rtl ? "ArrowLeft" : "ArrowRight";
    const back = rtl ? "ArrowRight" : "ArrowLeft";
    const steps: Record<string, number> = {
      [forward]: value + 5,
      ArrowUp: value + 5,
      [back]: value - 5,
      ArrowDown: value - 5,
      PageUp: value + duration / 10,
      PageDown: value - duration / 10,
      Home: 0,
      End: duration,
    };
    const next = steps[event.key];
    if (next === undefined) {
      return;
    }
    event.preventDefault();
    commit(next);
  };

  const input: ComponentProps<"input"> = {
    ref: inputRef,
    type: "range",
    min: 0,
    max: duration,
    step: 0.01,
    value: shownValue,
    disabled: disabled || duration <= 0,
    "aria-labelledby": rootId,
    "aria-valuetext": t("position", {
      current: formatTime(shownValue, locale),
      total: formatTime(duration, locale),
    }),
    onKeyDown: handleKeyDown,
    onChange: (event: ChangeEvent<HTMLInputElement>) =>
      commit(Number(event.target.value)),
    onFocus: (event) =>
      setFocusVisible(event.currentTarget.matches(":focus-visible")),
    onBlur: () => setFocusVisible(false),
  };

  const label = formatTime(
    running && runningSecond !== null ? runningSecond : shownValue,
    locale,
  );

  const context: WaveformContextValue = {
    variant,
    state,
    stream: state === "listening" ? stream : null,
    disabled,
    barCount,
    count,
    setMeasuredCount,
    progress,
    label,
    rootId,
    input,
    dragging,
  };

  return (
    <WaveformContext value={context}>
      <div
        ref={rootRef}
        id={rootId}
        data-slot="waveform"
        data-variant={variant}
        data-state={state}
        data-size={size}
        data-color={color}
        data-disabled={disabled || undefined}
        data-measured={count !== null || undefined}
        data-focus-visible={focusVisible || undefined}
        data-playing={running || undefined}
        data-dragging={dragging || undefined}
        data-at-edge={
          (isStatic && (progress <= 0 || progress >= 1)) || undefined
        }
        data-hovering={(isStatic && hovering) || undefined}
        role={isStatic ? "group" : "img"}
        aria-label={
          ariaLabel ?? (isStatic ? t("playbackPosition") : t("microphoneLevel"))
        }
        aria-disabled={disabled || undefined}
        className={cn(
          "outline-none data-[focus-visible]:focus-ring",
          className,
        )}
        style={
          isStatic
            ? ({ "--waveform-progress": progress, ...style } as CSSProperties)
            : style
        }
        onPointerDown={handlePointerDown}
        onPointerMove={handlePointerMove}
        onPointerUp={(event) => {
          onPointerUp?.(event);
          endDrag();
        }}
        onPointerCancel={(event) => {
          onPointerCancel?.(event);
          endDrag();
        }}
        onPointerEnter={(event) => {
          onPointerEnter?.(event);
          if (event.pointerType === "mouse") {
            writeHover(valueAt(event.clientX));
            setHovering(true);
          }
        }}
        onPointerLeave={(event) => {
          onPointerLeave?.(event);
          setHovering(false);
        }}
        {...props}
      >
        {children ?? (
          <>
            <WaveformBars />
            {isStatic && (
              <WaveformPlayhead>
                <WaveformPlayheadLabel />
              </WaveformPlayhead>
            )}
          </>
        )}
      </div>
    </WaveformContext>
  );
}

function barStyle(index: number, level: number | undefined) {
  const style: Record<string, number> = { "--_index": index };
  if (level !== undefined) {
    style["--_level"] = level;
  }
  return style as CSSProperties;
}

/** Seconds in a `<time>` custom property's computed value (`1.2s`, `800ms`). */
function parseTime(value: string, fallback: number) {
  const number = Number.parseFloat(value);
  if (!Number.isFinite(number)) {
    return fallback;
  }
  return value.trim().endsWith("ms") ? number : number * 1000;
}

function WaveformBars({
  peaks,
  className,
  style,
  ...props
}: ComponentProps<"div"> & {
  /** Amplitudes from 0 to 1 across the clip. Static only. Keep it stable. */
  peaks?: readonly number[];
}) {
  const {
    variant,
    state,
    stream,
    barCount,
    count,
    setMeasuredCount,
    progress,
  } = useWaveform("WaveformBars");
  const progressStyle = { "--waveform-progress": progress } as CSSProperties;
  const ref = useRef<HTMLDivElement>(null);
  const isStatic = variant === "static";

  // As many bars as fit: each takes its width plus an equal gap.
  useEffect(() => {
    const element = ref.current;
    if (!element || barCount !== undefined) {
      return;
    }
    const measure = () => {
      const bar =
        Number.parseFloat(
          getComputedStyle(element).getPropertyValue("--waveform-bar-width"),
        ) || 3;
      setMeasuredCount(
        Math.max(1, Math.floor((element.clientWidth + bar) / (bar * 2))),
      );
    };
    measure();
    const observer = new ResizeObserver(measure);
    observer.observe(element);
    return () => observer.disconnect();
  }, [barCount, setMeasuredCount]);

  // Live: the voice bands mirror out from the centre bar(s), low to high.
  const bands = Math.max(1, Math.ceil((count ?? 1) / 2));
  useAudioLevels(
    isStatic ? null : stream,
    (levels) => {
      const bars = ref.current?.children;
      if (!bars) {
        return;
      }
      for (let index = 0; index < bars.length; index++) {
        const band = Math.floor(Math.abs(2 * index - (bars.length - 1)) / 2);
        (bars[index] as HTMLElement | undefined)?.style.setProperty(
          "--_level",
          (levels[band] ?? 0).toFixed(3),
        );
      }
    },
    { bands },
  );

  // Drop the last live levels once the stream stops, so the bars settle.
  useEffect(() => {
    const element = ref.current;
    if (!element || isStatic || stream) {
      return;
    }
    for (const bar of element.querySelectorAll<HTMLElement>(
      '[data-slot="waveform-bar"]',
    )) {
      bar.style.removeProperty("--_level");
    }
  }, [isStatic, stream]);

  // Processing: a crest sweeps across the dots, eased in and out, from just
  // before the first bar to just past the last. It holds in the middle under
  // reduced motion.
  useEffect(() => {
    const element = ref.current;
    if (!element || state !== "processing" || count === null) {
      return;
    }
    if (window.matchMedia("(prefers-reduced-motion: reduce)").matches) {
      element.style.setProperty(
        "--_sweep",
        String(Math.floor((count - 1) / 2)),
      );
      return () => element.style.removeProperty("--_sweep");
    }
    const period = parseTime(
      getComputedStyle(element).getPropertyValue("--waveform-sweep-duration"),
      1200,
    );
    const start = performance.now();
    let frame = 0;
    const tick = (now: number) => {
      const t = ((now - start) % period) / period;
      const eased = (1 - Math.cos(Math.PI * t)) / 2;
      element.style.setProperty("--_sweep", String(-3 + (count + 5) * eased));
      frame = requestAnimationFrame(tick);
    };
    frame = requestAnimationFrame(tick);
    return () => {
      cancelAnimationFrame(frame);
      element.style.removeProperty("--_sweep");
    };
  }, [state, count]);

  const levels =
    isStatic && count !== null ? resamplePeaks(peaks ?? [], count) : null;
  const row = () =>
    Array.from({ length: count ?? 0 }, (_, index) => (
      <span
        // biome-ignore lint/suspicious/noArrayIndexKey: bars are positional and never reorder
        key={index}
        data-slot="waveform-bar"
        style={barStyle(index, levels?.[index])}
      />
    ));

  return (
    <div
      ref={ref}
      aria-hidden="true"
      data-slot="waveform-bars"
      className={className}
      style={{ "--_count": count ?? 0, ...style } as CSSProperties}
      {...props}
    >
      {row()}
      {isStatic && count !== null && (
        <>
          <div data-slot="waveform-preview">
            <div data-slot="waveform-preview-row">{row()}</div>
          </div>
          <div data-slot="waveform-played" style={progressStyle}>
            <div data-slot="waveform-played-row" style={progressStyle}>
              {row()}
            </div>
          </div>
        </>
      )}
    </div>
  );
}

/**
 * The slider thumb, required in a static waveform. Its line shows while the
 * clip plays or rests between its start and end, and on hover or focus.
 */
function WaveformPlayhead({
  className,
  style,
  children,
  onPointerEnter,
  onPointerLeave,
  ...props
}: ComponentProps<"div">) {
  const { variant, input, dragging, progress } =
    useWaveform("WaveformPlayhead");
  const [hovered, setHovered] = useState(false);
  const [focusVisible, setFocusVisible] = useState(false);
  if (variant !== "static") {
    return null;
  }
  return (
    <div
      data-slot="waveform-playhead"
      data-hovered={hovered || undefined}
      data-dragging={dragging || undefined}
      data-focus-visible={focusVisible || undefined}
      className={className}
      style={{ "--waveform-progress": progress, ...style } as CSSProperties}
      onPointerEnter={(event) => {
        onPointerEnter?.(event);
        if (event.pointerType === "mouse") {
          setHovered(true);
        }
      }}
      onPointerLeave={(event) => {
        onPointerLeave?.(event);
        setHovered(false);
      }}
      {...props}
    >
      <input
        className="sr-only"
        {...input}
        onFocus={(event) => {
          input.onFocus?.(event);
          setFocusVisible(event.currentTarget.matches(":focus-visible"));
        }}
        onBlur={(event) => {
          input.onBlur?.(event);
          setFocusVisible(false);
        }}
      />
      {children}
    </div>
  );
}

/**
 * The time badge above the playhead, shown on hover and while scrubbing.
 * Place it inside `WaveformPlayhead`.
 */
function WaveformPlayheadLabel({
  className,
  children,
  ...props
}: ComponentProps<"div">) {
  const { label } = useWaveform("WaveformPlayheadLabel");
  return (
    <div
      aria-hidden="true"
      data-slot="waveform-playhead-label"
      className={className}
      {...props}
    >
      {children ?? label}
    </div>
  );
}

export {
  Waveform,
  WaveformBars,
  WaveformParentContext,
  WaveformPlayhead,
  WaveformPlayheadLabel,
  type WaveformProps,
  type WaveformState,
};
