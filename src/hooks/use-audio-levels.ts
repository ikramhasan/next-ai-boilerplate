import { useEffect, useEffectEvent } from "react";

interface AudioLevelsOptions {
  /** How many levels to report, split evenly across the voice range. */
  bands?: number;
  /** AnalyserNode smoothing, 0 (none) to 1 (very slow). */
  smoothing?: number;
  /** Lowest and highest frequency analysed, in Hz (the voice range by default). */
  minFrequency?: number;
  maxFrequency?: number;
}

/**
 * Reads a live audio stream (a microphone from `getUserMedia`, or any
 * `MediaStream`) and calls `onLevels` once per animation frame with `bands`
 * levels from 0 (silent) to 1 (loudest). Pass `null` to stop.
 *
 * The callback runs outside React rendering, so write the levels straight to
 * the DOM (styles, CSS variables) instead of into state: that keeps a 60fps
 * meter from re-rendering the component every frame.
 */
export function useAudioLevels(
  stream: MediaStream | null | undefined,
  onLevels: (levels: number[]) => void,
  {
    bands = 1,
    smoothing = 0.75,
    minFrequency = 80,
    maxFrequency = 4000,
  }: AudioLevelsOptions = {},
) {
  const emit = useEffectEvent(onLevels);

  useEffect(() => {
    if (
      !stream ||
      stream.getAudioTracks().length === 0 ||
      typeof AudioContext === "undefined"
    ) {
      return;
    }

    const context = new AudioContext();
    let source: MediaStreamAudioSourceNode;
    try {
      source = context.createMediaStreamSource(stream);
    } catch {
      // A stream Web Audio can't read (ended or cross-origin): report nothing.
      void context.close();
      return;
    }

    // Browsers start an AudioContext suspended when it isn't created inside a
    // user gesture, and a suspended context reads silence. Resume it on the
    // next click or key press.
    const resume = () => {
      void context.resume();
    };
    if (context.state === "suspended") {
      window.addEventListener("pointerdown", resume, { once: true });
      window.addEventListener("keydown", resume, { once: true });
    }

    const analyser = context.createAnalyser();
    analyser.fftSize = 1024;
    analyser.smoothingTimeConstant = smoothing;
    source.connect(analyser);

    const data = new Uint8Array(analyser.frequencyBinCount);
    const binWidth = context.sampleRate / analyser.fftSize;
    const first = Math.max(1, Math.floor(minFrequency / binWidth));
    const last = Math.min(data.length, Math.ceil(maxFrequency / binWidth));
    const perBand = Math.max(1, (last - first) / bands);
    const levels = new Array<number>(bands).fill(0);
    let frame = 0;

    const tick = () => {
      analyser.getByteFrequencyData(data);
      for (let band = 0; band < bands; band++) {
        const start = Math.floor(first + band * perBand);
        const end = Math.max(
          start + 1,
          Math.floor(first + (band + 1) * perBand),
        );
        let sum = 0;
        for (let bin = start; bin < end; bin++) {
          sum += data[bin] ?? 0;
        }
        levels[band] = sum / (end - start) / 255;
      }
      emit(levels);
      frame = requestAnimationFrame(tick);
    };
    frame = requestAnimationFrame(tick);

    return () => {
      cancelAnimationFrame(frame);
      window.removeEventListener("pointerdown", resume);
      window.removeEventListener("keydown", resume);
      source.disconnect();
      void context.close();
    };
  }, [stream, bands, smoothing, minFrequency, maxFrequency]);
}
