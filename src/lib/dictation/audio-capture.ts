import { floatToPcm16, Resampler } from "./pcm";

/*
 * The microphone as 16 kHz mono PCM16 chunks of about 100 ms, through an
 * AudioWorklet (`pcm-capture.worklet.js`, bundled as a same-origin asset)
 * and the resampler in `pcm.ts`. Browser only.
 *
 * The AudioContext comes from the caller, created inside the click that
 * started dictation: Safari (iOS included) only lets a context run when it
 * was made or resumed in a user gesture, and by the time the microphone
 * opens that gesture is over. It runs at the device's own rate; Firefox
 * cannot feed a microphone into a context at another rate.
 */

const WORKLET_URL = new URL("./pcm-capture.worklet.js", import.meta.url);
const CHUNK_MS = 100;

export interface AudioCapture {
  stop: () => void;
}

/**
 * The constraints for speech: one channel, the browser's voice processing,
 * and the chosen device (`null` for the system default).
 */
export function speechConstraints(
  deviceId: string | null,
): MediaStreamConstraints {
  return {
    audio: {
      channelCount: 1,
      echoCancellation: true,
      noiseSuppression: true,
      autoGainControl: true,
      ...(deviceId ? { deviceId: { exact: deviceId } } : {}),
    },
  };
}

// Contexts that have the worklet: a switch of microphone mid-session
// captures again on the same context without loading it twice.
const loaded = new WeakMap<BaseAudioContext, Promise<void>>();

function loadWorklet(context: BaseAudioContext): Promise<void> {
  let loading = loaded.get(context);
  if (!loading) {
    loading = context.audioWorklet.addModule(WORKLET_URL);
    loading.catch(() => loaded.delete(context));
    loaded.set(context, loading);
  }
  return loading;
}

export async function startAudioCapture(
  stream: MediaStream,
  context: AudioContext,
  onChunk: (chunk: ArrayBuffer) => void,
): Promise<AudioCapture> {
  if (context.state === "suspended") {
    await context.resume().catch(() => undefined);
  }
  await loadWorklet(context);
  const source = context.createMediaStreamSource(stream);
  const node = new AudioWorkletNode(context, "pcm-capture", {
    numberOfInputs: 1,
    numberOfOutputs: 1,
    outputChannelCount: [1],
    processorOptions: {
      batch: Math.round((context.sampleRate * CHUNK_MS) / 1000),
    },
  });
  // Safari only runs nodes that reach the destination: through a muted gain.
  const mute = context.createGain();
  mute.gain.value = 0;
  const resampler = new Resampler(Math.round(context.sampleRate));
  let stopped = false;
  node.port.onmessage = (event: MessageEvent<Float32Array>) => {
    if (stopped) {
      return;
    }
    const samples = resampler.push(event.data);
    if (samples.length > 0) {
      onChunk(floatToPcm16(samples));
    }
  };
  source.connect(node);
  node.connect(mute);
  mute.connect(context.destination);
  return {
    stop() {
      if (stopped) {
        return;
      }
      stopped = true;
      node.port.onmessage = null;
      source.disconnect();
      node.disconnect();
      mute.disconnect();
    },
  };
}
