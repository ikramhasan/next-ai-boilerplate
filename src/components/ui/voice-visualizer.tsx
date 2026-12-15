"use client";

import { useTranslations } from "next-intl";
import {
  type ComponentProps,
  type CSSProperties,
  createContext,
  type ReactNode,
  type Ref,
  use,
  useEffect,
  useLayoutEffect,
  useRef,
  useState,
  useSyncExternalStore,
} from "react";
import { useAudioLevels } from "@/hooks/use-audio-levels";

// HeroUI Pro Voice Visualizer: a fixed box (sm 20×16, md 40×32, lg 96×64px)
// with a row of bars (default 5) that are 2/3/6px wide and gapped, at most
// 15/30/60px tall, and shrink to round dots at rest. Every state is drawn by a
// frame loop that writes each bar's `--_vv-level` (and `--_vv-pulse`):
// - idle: resting dots, 20% foreground.
// - connecting: muted dots whose opacity breathes 0.3–0.95 in a 1.4s wave.
// - listening / speaking: bars follow `stream` (or `level`); the middle bar
//   leads and each step outward lags 60ms and is 30% shorter (at 2 steps, 60%).
//   Bars rise with a 30ms time constant and fall with 120ms. Listening uses the
//   foreground, speaking the emphasis color; opacity is 0.45 + 0.55 × level.
// - thinking: a 1.2s travelling wave between 1/6 and 0.567 of the height; a
//   bar turns from the rest ink to the emphasis color as it crests.
// Moving between motions eases over a 240ms time constant, and state colors
// cross-fade over 200ms (160ms out-quint into listening, 240ms into idle).
// Under reduced motion each state draws one still shape and fades between
// states. Styles and tokens: the `voice-visualizer.tsx` block in globals.css.

type VoiceVisualizerState =
  | "idle"
  | "connecting"
  | "listening"
  | "thinking"
  | "speaking";

type Motion = "pulse" | "level" | "wave";

const MOTIONS: Record<VoiceVisualizerState, Motion | undefined> = {
  idle: undefined,
  connecting: "pulse",
  listening: "level",
  speaking: "level",
  thinking: "wave",
};

// The word announced for each state (`ui.voiceVisualizer.status.*`); idle
// announces nothing.
const ANNOUNCED_STATES = [
  "connecting",
  "listening",
  "thinking",
  "speaking",
] as const satisfies readonly VoiceVisualizerState[];

// The thinking wave's trough, as a share of the tallest bar.
const WAVE_FLOOR = 1 / 6;
const WAVE_PEAK = 0.567;
const WAVE_PERIOD = 1200;
const PULSE_PERIOD = 1400;
// How long each step away from the middle bar lags the voice, in ms.
const BAR_LAG = 60;

const clamp = (value: number) => Math.min(Math.max(value, 0), 1);

// Frame-rate independent easing toward `target` with time constant `tau` (ms).
const approach = (from: number, target: number, dt: number, tau: number) =>
  from + (target - from) * (1 - Math.exp(-dt / tau));

// The thinking wave's crest shape (0..1) and the connecting dots' opacity.
const crest = (phase: number) => ((1 + Math.sin(phase)) / 2) ** 1.5;
const breath = (phase: number) =>
  0.3 + ((0.95 - 0.3) * (1 + Math.sin(phase))) / 2;

// `useAudioLevels` reads bytes over -100..-30 dB (the AnalyserNode default);
// HeroUI reads -80..-20 dB. Map the band back onto HeroUI's range.
const fromAnalyser = (level: number) => clamp((70 * level - 20) / 60);

const REDUCED_MOTION = "(prefers-reduced-motion: reduce)";

function subscribeReducedMotion(onChange: () => void) {
  const query = window.matchMedia(REDUCED_MOTION);
  query.addEventListener("change", onChange);
  return () => query.removeEventListener("change", onChange);
}

const usePrefersReducedMotion = () =>
  useSyncExternalStore(
    subscribeReducedMotion,
    () => window.matchMedia(REDUCED_MOTION).matches,
    () => false,
  );

// Whether `stream` has an audio track yet. A WebRTC stream can start empty and
// gain one later; until then the bars follow `level`.
function useHasAudioTrack(stream: MediaStream | null | undefined) {
  return useSyncExternalStore(
    (onChange) => {
      if (!stream) return () => {};
      stream.addEventListener("addtrack", onChange);
      stream.addEventListener("removetrack", onChange);
      return () => {
        stream.removeEventListener("addtrack", onChange);
        stream.removeEventListener("removetrack", onChange);
      };
    },
    () => Boolean(stream && stream.getAudioTracks().length > 0),
    () => false,
  );
}

// The bar's drawn level, read back from its clip-path, so a new motion starts
// from where a CSS transition left the bar.
function drawnLevel(bar: HTMLElement) {
  const style = getComputedStyle(bar);
  const height = Number.parseFloat(style.height);
  const inset = Number.parseFloat(
    /inset\(\s*([\d.]+)px/.exec(style.clipPath)?.[1] ?? "",
  );
  return Number.isNaN(inset) || !height
    ? 0
    : clamp((height - 2 * inset) / height);
}

function useBarMotion(
  rootRef: { current: HTMLDivElement | null },
  {
    motion,
    level,
    stream,
  }: {
    motion: Motion | undefined;
    level: number | undefined;
    stream: MediaStream | null | undefined;
  },
) {
  const reducedMotion = usePrefersReducedMotion();
  const animate = motion !== undefined && !reducedMotion;
  const listen = motion === "level" && !reducedMotion;
  const hasAudio = useHasAudioTrack(stream);
  const liveStream = listen && hasAudio ? stream : null;

  const levelRef = useRef(level);
  const motionRef = useRef(motion);
  // The stream's level, or null until its analyser reports.
  const liveRef = useRef<number | null>(null);
  const kickRef = useRef<(() => void) | null>(null);

  useLayoutEffect(() => {
    levelRef.current = level;
    motionRef.current = motion;
    kickRef.current?.();
  });

  useAudioLevels(
    liveStream,
    (levels) => {
      liveRef.current = fromAnalyser(levels[0] ?? 0);
      kickRef.current?.();
    },
    { bands: 1, smoothing: 0.8, minFrequency: 0, maxFrequency: 2000 },
  );

  useEffect(() => {
    if (!liveStream) return;
    return () => {
      liveRef.current = null;
      kickRef.current?.();
    };
  }, [liveStream]);

  useEffect(() => {
    const root = rootRef.current;
    if (!animate || !root) return;

    const direction = getComputedStyle(root).direction === "rtl" ? -1 : 1;
    const eased = new Map<HTMLElement, number>();
    const levels = new Map<HTMLElement, string>();
    const pulses = new Map<HTMLElement, string>();
    const history: { level: number; time: number }[] = [];
    let frame = 0;
    let last: number | undefined;
    let settled = true;
    let elapsed = 0;
    let wave = 0;
    let pulse = 0;
    let lastLevel = 0;

    const levelAt = (time: number) => {
      for (let index = history.length - 1; index >= 0; index--) {
        const entry = history[index];
        if (entry && entry.time <= time) return entry.level;
      }
      return history[0]?.level ?? 0;
    };

    const writeLevel = (
      bar: HTMLElement,
      target: number,
      dt: number,
      idle: boolean,
    ) => {
      const current = eased.get(bar) ?? drawnLevel(bar);
      const next = idle
        ? approach(current, target, dt, 60)
        : approach(current, target, dt, target > current ? 30 : 120);
      const text = idle ? next.toFixed(3) : next.toFixed(2);
      eased.set(bar, next);
      if (text !== target.toFixed(2)) settled = false;
      if (levels.get(bar) !== text) {
        levels.set(bar, text);
        bar.style.setProperty("--_vv-level", text);
      }
    };

    const writePulse = (bar: HTMLElement, value: number) => {
      const text = value.toFixed(3);
      if (pulses.get(bar) !== text) {
        pulses.set(bar, text);
        bar.style.setProperty("--_vv-pulse", text);
      }
    };

    const tick = (now: number) => {
      const current = motionRef.current;
      const isWave = current === "wave";
      const isPulse = current === "pulse";
      const live = current === "level" ? liveRef.current : null;
      const dt = last === undefined ? 0 : Math.min(now - last, 100);
      const bars = root.querySelectorAll<HTMLElement>(
        '[data-slot="voice-visualizer-bar"]',
      );
      const center = (bars.length - 1) / 2;
      const step = (2 * Math.PI) / (bars.length + 1);

      last = now;
      settled = true;
      elapsed += dt;
      wave = approach(wave, isWave ? 1 : 0, dt, 240);
      pulse = approach(pulse, isPulse ? 1 : 0, dt, 240);
      if (!isWave && wave < 0.001) wave = 0;
      if (!isPulse && pulse < 0.001) pulse = 0;

      // The voice level now: the stream, the `level` prop, or the last level
      // fading out as the wave or pulse takes over.
      let voice: number;
      if (live !== null) voice = live;
      else if (current === "level") voice = clamp(levelRef.current ?? 0);
      else voice = lastLevel * (1 - Math.max(wave, pulse));
      if (current === "level") lastLevel = voice;

      history.push({ level: voice, time: now });
      while (
        history.length > 1 &&
        (history[1]?.time ?? now) <= now - BAR_LAG * center
      ) {
        history.shift();
      }

      const wavePhase = (2 * Math.PI * elapsed) / WAVE_PERIOD;
      const pulsePhase = (2 * Math.PI * elapsed) / PULSE_PERIOD;
      for (const [index, bar] of bars.entries()) {
        const distance = Math.abs(index - center);
        const spread = distance / Math.max(center, 1);
        const phase = direction * index * step;
        const voiced = levelAt(now - BAR_LAG * distance) * (1 - 0.6 * spread);
        const thinking =
          (WAVE_FLOOR +
            (1 - 0.25 * spread ** 2) *
              crest(wavePhase - phase) *
              (WAVE_PEAK - WAVE_FLOOR)) *
          wave;
        writeLevel(bar, Math.max(voiced, thinking), dt, isWave || isPulse);
        if (pulse || pulses.has(bar)) {
          writePulse(bar, 1 - pulse * (1 - breath(pulsePhase - phase)));
        }
      }

      if (!root.hasAttribute("data-drawing")) {
        root.setAttribute("data-drawing", "");
      }

      const done =
        live === null &&
        !isWave &&
        !isPulse &&
        !wave &&
        !pulse &&
        settled &&
        history.every((entry) => entry.level === voice);
      if (done) {
        frame = 0;
        last = undefined;
      } else {
        frame = requestAnimationFrame(tick);
      }
    };

    const kick = () => {
      if (!frame) frame = requestAnimationFrame(tick);
    };
    kickRef.current = kick;
    if (
      liveRef.current !== null ||
      levelRef.current !== undefined ||
      motionRef.current !== "level"
    ) {
      kick();
    }

    // Removing the inline levels and `data-drawing` hands the bars back to
    // CSS, which eases them to the next state's shape.
    return () => {
      kickRef.current = null;
      cancelAnimationFrame(frame);
      root.removeAttribute("data-drawing");
      for (const bar of levels.keys()) bar.style.removeProperty("--_vv-level");
      for (const bar of pulses.keys()) bar.style.removeProperty("--_vv-pulse");
    };
  }, [animate, rootRef]);

  return () => kickRef.current?.();
}

// Lets the bars restart the frame loop when their count changes.
const VoiceVisualizerContext = createContext<(() => void) | undefined>(
  undefined,
);

function assignRef<T>(ref: Ref<T> | undefined, value: T | null) {
  if (typeof ref === "function") ref(value);
  else if (ref) ref.current = value;
}

function VoiceVisualizer({
  state = "idle",
  size = "md",
  color = "accent",
  stream,
  level,
  disabled,
  statusLabel,
  className,
  children,
  ref,
  ...props
}: Omit<ComponentProps<"div">, "color"> & {
  /** Session state; each has its own motion. */
  state?: VoiceVisualizerState;
  /** Box size: 20 × 16 (voice bar), 40 × 32, or 96 × 64px (session panel). */
  size?: "sm" | "md" | "lg";
  /** Ink for the agent's voice and thinking. The user's voice stays neutral. */
  color?: "accent" | "default" | "current";
  /**
   * Audio drawn while listening or speaking: the microphone or the agent.
   * Wins over `level` once it has an audio track. You stop it.
   */
  stream?: MediaStream | null;
  /** Level from 0 to 1, such as a voice SDK's volume, eased every frame. */
  level?: number;
  /** Dims to resting dots and stops every motion. */
  disabled?: boolean;
  /** Replaces the word announced when the state changes; `null` silences it. */
  statusLabel?: ReactNode;
}) {
  const t = useTranslations("ui.voiceVisualizer.status");
  const rootRef = useRef<HTMLDivElement | null>(null);
  const kick = useBarMotion(rootRef, {
    motion: disabled ? undefined : MOTIONS[state],
    level,
    stream,
  });

  // Announce state changes, but not the first state.
  const [initialState] = useState(state);
  const [hasChanged, setHasChanged] = useState(false);
  if (!hasChanged && state !== initialState) setHasChanged(true);
  const announcement =
    statusLabel === undefined ? statusText(t, state) : statusLabel;

  return (
    // A polite status region, like HeroUI's (<output> is for form results).
    <div
      ref={(node) => {
        rootRef.current = node;
        assignRef(ref, node);
      }}
      role="status"
      data-slot="voice-visualizer"
      data-state={state}
      data-size={size}
      data-color={color}
      data-disabled={disabled ? "true" : undefined}
      className={className}
      {...props}
    >
      <VoiceVisualizerContext value={kick}>
        {children ?? <VoiceVisualizerBars />}
      </VoiceVisualizerContext>
      <span data-slot="voice-visualizer-status" className="sr-only">
        {hasChanged ? announcement : null}
      </span>
    </div>
  );
}

function statusText(
  t: ReturnType<typeof useTranslations<"ui.voiceVisualizer.status">>,
  state: VoiceVisualizerState,
): string {
  const announced = ANNOUNCED_STATES.find((candidate) => candidate === state);
  return announced ? t(announced) : "";
}

function VoiceVisualizerBars({
  barCount = 5,
  className,
  style,
  ...props
}: ComponentProps<"div"> & {
  /** Number of bars, centered in the box. */
  barCount?: number;
}) {
  const kick = use(VoiceVisualizerContext);

  // Restart the loop when the bars change, so it draws the new ones.
  useLayoutEffect(() => {
    kick?.();
  }, [barCount, kick]);

  return (
    <div
      aria-hidden="true"
      data-slot="voice-visualizer-bars"
      className={className}
      style={{ "--_vv-count": barCount, ...style } as CSSProperties}
      {...props}
    >
      {Array.from({ length: barCount }, (_, index) => (
        <span
          key={index}
          data-slot="voice-visualizer-bar"
          style={{ "--_vv-index": index } as CSSProperties}
        />
      ))}
    </div>
  );
}

export { VoiceVisualizer, VoiceVisualizerBars, type VoiceVisualizerState };
