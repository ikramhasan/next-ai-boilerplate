/**
 * Waveform peaks: amplitudes from 0 to 1 that `WaveformBars` draws for a
 * recorded clip. `getAudioPeaks` decodes a clip with Web Audio; the pure
 * helpers below reduce and resample the numbers.
 */

const round = (value: number) => Math.round(value * 100) / 100;

/**
 * Reduces decoded channel data to `count` peaks: the loudest sample (of any
 * channel) in each of `count` equal slices, scaled so the loudest peak is 1
 * and rounded to two decimals, small enough to store with the clip.
 */
export function reducePeaks(
  channels: readonly ArrayLike<number>[],
  count: number,
): number[] {
  const length = Math.max(0, ...channels.map((channel) => channel.length));
  if (count <= 0 || length === 0) {
    return [];
  }

  const peaks = new Array<number>(count).fill(0);
  for (let index = 0; index < count; index++) {
    const start = Math.floor((index * length) / count);
    const end = Math.max(start + 1, Math.floor(((index + 1) * length) / count));
    let peak = 0;
    for (const channel of channels) {
      for (
        let sample = start;
        sample < end && sample < channel.length;
        sample++
      ) {
        const value = Math.abs(channel[sample] ?? 0);
        if (value > peak) {
          peak = value;
        }
      }
    }
    peaks[index] = peak;
  }

  const loudest = Math.max(...peaks);
  return loudest > 0 ? peaks.map((peak) => round(peak / loudest)) : peaks;
}

/**
 * Fits `peaks` to `count` bars: the loudest peak of each slice when there are
 * more peaks than bars (so short transients survive), linear interpolation
 * when there are fewer. Values are clamped to 0..1.
 */
export function resamplePeaks(peaks: readonly number[], count: number) {
  const clamp = (value: number) => Math.min(1, Math.max(0, value));
  if (count <= 0 || peaks.length === 0) {
    return new Array<number>(Math.max(0, count)).fill(0);
  }
  if (peaks.length === count) {
    return peaks.map(clamp);
  }

  const result = new Array<number>(count).fill(0);
  if (peaks.length > count) {
    for (let index = 0; index < count; index++) {
      const start = Math.floor((index * peaks.length) / count);
      const end = Math.max(
        start + 1,
        Math.floor(((index + 1) * peaks.length) / count),
      );
      let peak = 0;
      for (let source = start; source < end; source++) {
        peak = Math.max(peak, peaks[source] ?? 0);
      }
      result[index] = clamp(peak);
    }
    return result;
  }

  for (let index = 0; index < count; index++) {
    const position =
      count === 1 ? 0 : (index * (peaks.length - 1)) / (count - 1);
    const before = Math.floor(position);
    const after = Math.min(peaks.length - 1, before + 1);
    const mix = position - before;
    result[index] = clamp(
      (peaks[before] ?? 0) * (1 - mix) + (peaks[after] ?? 0) * mix,
    );
  }
  return result;
}

async function readSource(
  source: string | URL | Blob | ArrayBuffer,
  signal: AbortSignal | undefined,
) {
  if (source instanceof ArrayBuffer) {
    // decodeAudioData detaches the buffer it's given; keep the caller's intact.
    return source.slice(0);
  }
  if (source instanceof Blob) {
    return source.arrayBuffer();
  }
  const response = await fetch(source, { signal });
  if (!response.ok) {
    throw new Error(`Couldn't load audio (${response.status})`);
  }
  return response.arrayBuffer();
}

/**
 * Decodes a clip into `count` peaks from 0 to 1 for `WaveformBars`, the
 * loudest being 1. Resolves `[]` without Web Audio, as on the server. Rejects
 * with the signal's reason when aborted.
 *
 * Compute peaks once, when the audio is uploaded or generated, and store them
 * with it, so the waveform renders before the audio loads.
 */
export async function getAudioPeaks(
  source: string | URL | Blob | ArrayBuffer,
  count: number,
  { signal }: { signal?: AbortSignal } = {},
): Promise<number[]> {
  if (typeof OfflineAudioContext === "undefined" || count <= 0) {
    return [];
  }
  signal?.throwIfAborted();
  const data = await readSource(source, signal);
  signal?.throwIfAborted();

  // An offline context decodes without touching the audio hardware or the
  // autoplay policy. Its own length doesn't matter for decoding.
  const context = new OfflineAudioContext(1, 1, 44_100);
  const buffer = await context.decodeAudioData(data);
  signal?.throwIfAborted();

  const channels = Array.from({ length: buffer.numberOfChannels }, (_, index) =>
    buffer.getChannelData(index),
  );
  return reducePeaks(channels, count);
}
