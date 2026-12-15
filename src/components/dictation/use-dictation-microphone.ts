"use client";

import {
  useEffect,
  useEffectEvent,
  useState,
  useSyncExternalStore,
} from "react";
import type { MicSelectorDevice } from "@/components/ui/mic-selector";
import {
  type AudioInput,
  microphoneChoiceStore,
  resolveMicrophone,
} from "@/lib/dictation/microphone";

/*
 * The microphone dictation uses, for the composer's menu and the settings
 * page alike: the choice saved in this browser, resolved against the inputs
 * present now. `deviceId` is what to open (null: the system default) and
 * what `MicSelector` shows as picked, so a chosen device that is unplugged
 * shows the default picked while staying remembered for when it is back.
 */

async function readInputs(): Promise<AudioInput[] | null> {
  const media = navigator.mediaDevices;
  if (!media?.enumerateDevices) {
    return null;
  }
  try {
    return (await media.enumerateDevices())
      .filter((device) => device.kind === "audioinput")
      .map(({ deviceId, label }) => ({ deviceId, label }));
  } catch {
    return null;
  }
}

export interface DictationMicrophone {
  /** The chosen device when present; null follows the system default. */
  deviceId: string | null;
  /** Saves a device (`MicSelector`'s `onDeviceChange`); null for the default. */
  choose: (deviceId: string | null) => void;
}

export function useDictationMicrophone({
  devices,
}: {
  /** A fixed list in place of the browser's (stories). */
  devices?: readonly MicSelectorDevice[];
} = {}): DictationMicrophone {
  const choice = useSyncExternalStore(
    microphoneChoiceStore.subscribe,
    microphoneChoiceStore.get,
    () => null,
  );
  const [browserInputs, setBrowserInputs] = useState<AudioInput[]>([]);
  const inputs =
    devices?.map((device) => ({ deviceId: device.id, label: device.label })) ??
    browserInputs;

  const refresh = useEffectEvent(async () => {
    const next = await readInputs();
    if (next) {
      setBrowserInputs(next);
    }
    return next;
  });

  // The inputs, again when devices come and go and when access is granted
  // (names and ids appear only then).
  const fixed = devices !== undefined;
  useEffect(() => {
    if (fixed) {
      return;
    }
    const media = navigator.mediaDevices;
    let cancelled = false;
    let permission: PermissionStatus | undefined;
    const update = () => void refresh();
    update();
    media?.addEventListener("devicechange", update);
    navigator.permissions
      ?.query({ name: "microphone" as PermissionName })
      .then((status) => {
        if (cancelled) {
          return;
        }
        permission = status;
        status.addEventListener("change", update);
      })
      .catch(() => undefined);
    return () => {
      cancelled = true;
      media?.removeEventListener("devicechange", update);
      permission?.removeEventListener("change", update);
    };
  }, [fixed]);

  const deviceId = resolveMicrophone(choice, inputs);

  function choose(next: string | null) {
    if (next === null) {
      microphoneChoiceStore.set(null);
      return;
    }
    const known = inputs.find((input) => input.deviceId === next);
    microphoneChoiceStore.set({ deviceId: next, label: known?.label ?? "" });
    if (known?.label || fixed) {
      return;
    }
    // Picked right after access was granted: the name is not read yet.
    void refresh().then((read) => {
      const label = read?.find((input) => input.deviceId === next)?.label;
      if (label && microphoneChoiceStore.get()?.deviceId === next) {
        microphoneChoiceStore.set({ deviceId: next, label });
      }
    });
  }

  return { deviceId, choose };
}
