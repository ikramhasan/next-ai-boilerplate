/*
 * The microphone dictation listens to: the user's choice, kept in this
 * browser only (a device id means nothing on another computer), and how
 * that choice is found among the inputs present now. Client-safe; the
 * store touches `localStorage` only inside its functions.
 *
 * No choice means the system default, which follows the operating system
 * (plug in a headset and it is used). A chosen device that is not connected
 * is not forgotten: dictation uses the default until it is back. The label
 * is kept next to the id because some browsers issue new ids (a new
 * session, cleared site data) for the same device.
 */

export interface MicrophoneChoice {
  deviceId: string;
  label: string;
}

/** What `enumerateDevices()` reports for an audio input. */
export interface AudioInput {
  deviceId: string;
  label: string;
}

const STORAGE_KEY = "dictation:microphone";

/** Chrome's aliases for the system default; never a device of their own. */
const ALIASES = new Set(["", "default", "communications"]);

/** The stored choice, or null for anything else (absent, old, edited). */
export function parseMicrophoneChoice(
  raw: string | null,
): MicrophoneChoice | null {
  if (!raw) {
    return null;
  }
  let value: unknown;
  try {
    value = JSON.parse(raw);
  } catch {
    return null;
  }
  if (typeof value !== "object" || value === null) {
    return null;
  }
  const { deviceId, label } = value as Record<string, unknown>;
  if (
    typeof deviceId !== "string" ||
    typeof label !== "string" ||
    ALIASES.has(deviceId)
  ) {
    return null;
  }
  return { deviceId, label };
}

/**
 * The id to open for a choice among the inputs present now: the same id,
 * else a device with the same (non-empty) label, else null (the default).
 */
export function resolveMicrophone(
  choice: MicrophoneChoice | null,
  inputs: readonly AudioInput[],
): string | null {
  if (!choice) {
    return null;
  }
  const real = inputs.filter((input) => !ALIASES.has(input.deviceId));
  if (real.some((input) => input.deviceId === choice.deviceId)) {
    return choice.deviceId;
  }
  if (choice.label === "") {
    return null;
  }
  return real.find((input) => input.label === choice.label)?.deviceId ?? null;
}

/*
 * The store: one snapshot per stored string, so `useSyncExternalStore`
 * sees the same object until the choice changes; other tabs report theirs
 * through the `storage` event.
 */

const listeners = new Set<() => void>();
let cached: { raw: string | null; choice: MicrophoneChoice | null } = {
  raw: null,
  choice: null,
};

function readRaw(): string | null {
  try {
    return window.localStorage.getItem(STORAGE_KEY);
  } catch {
    // Storage blocked (privacy settings): no choice.
    return null;
  }
}

function emit() {
  for (const listener of listeners) {
    listener();
  }
}

function onStorage(event: StorageEvent) {
  if (event.key === STORAGE_KEY || event.key === null) {
    emit();
  }
}

export const microphoneChoiceStore = {
  subscribe(listener: () => void) {
    if (listeners.size === 0) {
      window.addEventListener("storage", onStorage);
    }
    listeners.add(listener);
    return () => {
      listeners.delete(listener);
      if (listeners.size === 0) {
        window.removeEventListener("storage", onStorage);
      }
    };
  },

  get(): MicrophoneChoice | null {
    const raw = readRaw();
    if (raw !== cached.raw) {
      cached = { raw, choice: parseMicrophoneChoice(raw) };
    }
    return cached.choice;
  },

  /** Saves a device, or `null` to follow the system default. */
  set(choice: MicrophoneChoice | null) {
    try {
      if (choice) {
        window.localStorage.setItem(STORAGE_KEY, JSON.stringify(choice));
      } else {
        window.localStorage.removeItem(STORAGE_KEY);
      }
    } catch {
      // Storage blocked: nothing is remembered and the default stays.
    }
    emit();
  },
};
