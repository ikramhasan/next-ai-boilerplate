/*
 * The dictation capture AudioWorklet (`audio-capture.ts` loads it). Mixes the
 * microphone down to mono and posts it to the page in batches (about 100 ms
 * each), at the context's own sample rate; the page resamples and encodes.
 *
 * Plain JavaScript, served as its own same-origin file: the CSP allows
 * scripts from 'self' only (no blob: URLs), and worklets cannot import the
 * app's modules.
 */

class PcmCapture extends AudioWorkletProcessor {
  constructor(options) {
    super();
    const batch = options?.processorOptions?.batch;
    this.size = Number.isInteger(batch) && batch > 0 ? batch : 4800;
    this.buffer = new Float32Array(this.size);
    this.length = 0;
  }

  process(inputs) {
    const channels = inputs[0];
    const first = channels?.[0];
    if (!first) {
      return true;
    }
    const count = channels.length;
    for (let index = 0; index < first.length; index++) {
      let sum = 0;
      for (let channel = 0; channel < count; channel++) {
        sum += channels[channel][index];
      }
      this.buffer[this.length] = sum / count;
      this.length += 1;
      if (this.length === this.size) {
        this.port.postMessage(this.buffer, [this.buffer.buffer]);
        this.buffer = new Float32Array(this.size);
        this.length = 0;
      }
    }
    return true;
  }
}

registerProcessor("pcm-capture", PcmCapture);
