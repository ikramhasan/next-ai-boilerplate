/*
 * Microphone audio as the provider wants it: 16 kHz mono signed 16-bit
 * little-endian PCM (`pcm_s16le`). The capture worklet hands over float
 * samples at the AudioContext's own rate (44.1 or 48 kHz, whatever the
 * device runs at: Firefox refuses to mix a microphone into a context at
 * another rate), and these helpers bring them down. Pure and client-safe.
 */

const PCM_SAMPLE_RATE = 16_000;

/**
 * A streaming decimator: each output sample is the mean of the input
 * samples it covers (a box filter, enough of a low-pass for speech), with
 * fractional boundaries carried across calls, so 44.1 kHz comes out at
 * exactly 16 kHz on average and nothing is lost between chunks.
 */
export class Resampler {
  private readonly inputRate: number;
  private readonly outputRate: number;
  private sum = 0;
  private count = 0;
  // Positions in integer units (input samples × output rate), so the
  // boundaries never drift: no floating-point ratio is accumulated.
  private consumed = 0;
  private boundary: number;

  constructor(inputRate: number, outputRate = PCM_SAMPLE_RATE) {
    if (
      !(
        Number.isInteger(inputRate) &&
        Number.isInteger(outputRate) &&
        inputRate > 0 &&
        outputRate > 0
      )
    ) {
      throw new RangeError("Sample rates must be positive whole numbers.");
    }
    this.inputRate = inputRate;
    this.outputRate = outputRate;
    this.boundary = inputRate;
  }

  push(input: Float32Array): Float32Array {
    // Upsampling (a context below 16 kHz) repeats samples: rare, harmless.
    const capacity =
      Math.ceil(((input.length + 1) * this.outputRate) / this.inputRate) + 1;
    const output = new Float32Array(capacity);
    let written = 0;
    for (const sample of input) {
      this.sum += sample;
      this.count += 1;
      this.consumed += this.outputRate;
      while (this.consumed >= this.boundary) {
        output[written] = this.sum / this.count;
        written += 1;
        this.boundary += this.inputRate;
        if (this.consumed < this.boundary) {
          this.sum = 0;
          this.count = 0;
        }
      }
      // Keep the counters small on a long session.
      if (this.count === 0) {
        this.boundary -= this.consumed;
        this.consumed = 0;
      }
    }
    return output.subarray(0, written);
  }
}

/** Float samples (-1..1, clamped) as little-endian signed 16-bit PCM. */
export function floatToPcm16(samples: Float32Array): ArrayBuffer {
  const buffer = new ArrayBuffer(samples.length * 2);
  const view = new DataView(buffer);
  for (let index = 0; index < samples.length; index++) {
    const value = Math.max(-1, Math.min(1, samples[index] ?? 0));
    view.setInt16(
      index * 2,
      value < 0 ? Math.round(value * 0x8000) : Math.round(value * 0x7fff),
      true,
    );
  }
  return buffer;
}

/** How long a chunk of 16 kHz PCM16 lasts, in milliseconds. */
export function pcmDurationMs(bytes: number): number {
  return (bytes / 2 / PCM_SAMPLE_RATE) * 1000;
}
