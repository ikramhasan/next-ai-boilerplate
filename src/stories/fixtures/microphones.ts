import type { MicSelectorDevice } from "@/components/ui/mic-selector";
import { playSampleVoice } from "@/stories/sample-voice";

/*
 * Synthetic microphones for the dictation stories, so a microphone menu
 * never asks the browser for access. Each one "hears" its own generated
 * speaker; the menu stops the tracks when its level preview ends, which
 * stops the sample too.
 */

export const STORY_MICROPHONES: readonly MicSelectorDevice[] = [
  { id: "macbook-pro", label: "MacBook Pro Microphone", isDefault: true },
  { id: "airpods-pro", label: "AirPods Pro" },
  { id: "shure-mv7", label: "Shure MV7+ (USB)" },
];

const SEEDS: Record<string, number> = {
  "macbook-pro": 1,
  "airpods-pro": 4,
  "shure-mv7": 7,
};

/** A looping, inaudible sample voice for a device's level preview. */
export function storyMicrophoneStream(deviceId: string | null) {
  const sample = playSampleVoice({
    seed: SEEDS[deviceId ?? "macbook-pro"] ?? 1,
    loop: true,
    audible: false,
  });
  // The sample's own stop stops the tracks too: run each once.
  let stopped = false;
  for (const track of sample.stream.getTracks()) {
    const stopTrack = track.stop.bind(track);
    track.stop = () => {
      stopTrack();
      if (!stopped) {
        stopped = true;
        sample.stop();
      }
    };
  }
  return Promise.resolve(sample.stream);
}
