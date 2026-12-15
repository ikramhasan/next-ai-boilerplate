/**
 * A synthetic, speech-like voice clip for the audio stories: syllables of a
 * pitched, formant-filtered tone with natural-ish pauses between words. It's
 * generated in the browser, so the stories need no audio files, network, or
 * microphone, and it's deterministic, so its waveform looks the same every time.
 */

const SAMPLE_RATE = 22_050;

// Small seeded PRNG (mulberry32).
function random(seed: number) {
  let state = seed;
  return () => {
    state = (state + 0x6d2b79f5) | 0;
    let t = Math.imul(state ^ (state >>> 15), 1 | state);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4_294_967_296;
  };
}

function synthesize(seconds: number, seed: number) {
  const rand = random(seed);
  const samples = new Float32Array(Math.round(seconds * SAMPLE_RATE));
  let position = Math.round(0.15 * SAMPLE_RATE);

  while (position < samples.length - 0.3 * SAMPLE_RATE) {
    const syllables = 2 + Math.floor(rand() * 4);
    for (let syllable = 0; syllable < syllables; syllable++) {
      const length = Math.round((0.09 + rand() * 0.16) * SAMPLE_RATE);
      const pitch = 130 + rand() * 90;
      const loudness = 0.35 + rand() * 0.6;
      const formant = 500 + rand() * 1500;
      for (let i = 0; i < length && position + i < samples.length; i++) {
        const progress = i / length;
        const envelope = Math.sin(Math.PI * progress) ** 1.5 * loudness;
        const time = (position + i) / SAMPLE_RATE;
        const f0 = pitch * (1 + 0.03 * Math.sin(2 * Math.PI * 5 * time));
        let value = 0;
        for (let harmonic = 1; harmonic <= 8; harmonic++) {
          const frequency = f0 * harmonic;
          const weight = 1 / (1 + ((frequency - formant) / 400) ** 2);
          value +=
            (Math.sin(2 * Math.PI * frequency * time) * weight) / harmonic;
        }
        samples[position + i] = value * envelope * 0.5;
      }
      position += length + Math.round(rand() * 0.05 * SAMPLE_RATE);
    }
    position += Math.round((0.18 + rand() * 0.35) * SAMPLE_RATE);
  }

  return samples;
}

function encodeWav(samples: Float32Array) {
  const buffer = new ArrayBuffer(44 + samples.length * 2);
  const view = new DataView(buffer);
  const write = (offset: number, text: string) => {
    for (let i = 0; i < text.length; i++) {
      view.setUint8(offset + i, text.charCodeAt(i));
    }
  };
  write(0, "RIFF");
  view.setUint32(4, 36 + samples.length * 2, true);
  write(8, "WAVE");
  write(12, "fmt ");
  view.setUint32(16, 16, true);
  view.setUint16(20, 1, true); // PCM
  view.setUint16(22, 1, true); // mono
  view.setUint32(24, SAMPLE_RATE, true);
  view.setUint32(28, SAMPLE_RATE * 2, true);
  view.setUint16(32, 2, true);
  view.setUint16(34, 16, true);
  write(36, "data");
  view.setUint32(40, samples.length * 2, true);
  samples.forEach((sample, index) => {
    const clamped = Math.max(-1, Math.min(1, sample));
    view.setInt16(44 + index * 2, clamped * 0x7fff, true);
  });
  return new Blob([buffer], { type: "audio/wav" });
}

const blobs = new Map<string, Blob>();
const urls = new Map<string, string>();

/**
 * A generated voice clip (WAV). Different seeds give different "speakers";
 * the same arguments return the same clip. Give this, not its URL, to
 * `getAudioPeaks`: it fetches a URL, and the CSP lets nothing fetch `blob:`.
 */
export function sampleVoiceBlob({ seconds = 8, seed = 1 } = {}) {
  const key = `${seconds}:${seed}`;
  let blob = blobs.get(key);
  if (!blob) {
    blob = encodeWav(synthesize(seconds, seed));
    blobs.set(key, blob);
  }
  return blob;
}

/**
 * An object URL for `sampleVoiceBlob`, usable as an `<audio src>`. The same
 * arguments return the same URL. Browser only.
 */
export function sampleVoiceUrl({ seconds = 8, seed = 1 } = {}) {
  const key = `${seconds}:${seed}`;
  let url = urls.get(key);
  if (!url) {
    url = URL.createObjectURL(sampleVoiceBlob({ seconds, seed }));
    urls.set(key, url);
  }
  return url;
}

/**
 * Plays a generated voice clip into a live `MediaStream`, standing in for a
 * microphone (`getUserMedia`) in stories. Set `audible` to also play it through
 * the speakers. Call `stop()` to end it early; `ended` resolves when it ends.
 * Browser only, and call it from a user gesture so the AudioContext may start.
 */
export function playSampleVoice({
  seconds = 8,
  seed = 1,
  audible = false,
  loop = false,
} = {}) {
  const context = new AudioContext();
  const samples = synthesize(seconds, seed);
  const buffer = context.createBuffer(1, samples.length, SAMPLE_RATE);
  buffer.copyToChannel(samples, 0);

  const source = context.createBufferSource();
  source.buffer = buffer;
  source.loop = loop;
  const destination = context.createMediaStreamDestination();
  source.connect(destination);
  if (audible) {
    source.connect(context.destination);
  }

  const ended = new Promise<void>((resolve) => {
    source.addEventListener("ended", () => resolve(), { once: true });
  });
  source.start();

  return {
    stream: destination.stream,
    ended,
    stop() {
      try {
        source.stop();
      } catch {
        // Already stopped.
      }
      for (const track of destination.stream.getTracks()) {
        track.stop();
      }
      void context.close();
    },
  };
}
