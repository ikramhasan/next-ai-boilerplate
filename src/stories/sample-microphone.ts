import { useEffect, useRef } from "react";
import type { SpeechInputState } from "@/components/ui/speech-input";
import { playSampleVoice } from "@/stories/sample-voice";

/**
 * A sample voice stands in for the microphone, so the stories need no
 * microphone access. It stops once the recording ends.
 */
export function useSampleMicrophone(seed: number, seconds = 4) {
  const sample = useRef<ReturnType<typeof playSampleVoice> | null>(null);
  const stop = () => {
    sample.current?.stop();
    sample.current = null;
  };
  useEffect(
    () => () => {
      sample.current?.stop();
      sample.current = null;
    },
    [],
  );
  return {
    getStream: () => {
      stop();
      const next = playSampleVoice({ seed, seconds, audible: false });
      sample.current = next;
      return Promise.resolve(next.stream);
    },
    onStatusChange: (status: SpeechInputState) => {
      if (status !== "requesting" && status !== "recording") {
        stop();
      }
    },
  };
}
