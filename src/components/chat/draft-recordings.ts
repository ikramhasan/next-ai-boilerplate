/*
 * The recordings in a chat's unsent message, kept in localStorage beside
 * the draft's text (the same `chat-draft:` prefix, so whatever wipes drafts
 * wipes these). Only their ids and what the card shows: the file and its
 * transcript are on the server, which is asked how each one is doing.
 */

export interface KeptRecording {
  id: string;
  name: string;
  size: number;
  mediaType: string;
}

const keyOf = (chatKey: string) => `chat-draft:${chatKey}:recordings`;

function isKept(value: unknown): value is KeptRecording {
  const kept = value as Partial<KeptRecording> | null;
  return (
    typeof kept === "object" &&
    kept !== null &&
    typeof kept.id === "string" &&
    typeof kept.name === "string" &&
    typeof kept.size === "number" &&
    typeof kept.mediaType === "string"
  );
}

export function keptRecordings(chatKey: string): KeptRecording[] {
  try {
    const stored: unknown = JSON.parse(
      localStorage.getItem(keyOf(chatKey)) ?? "[]",
    );
    return Array.isArray(stored) ? stored.filter(isKept) : [];
  } catch {
    return [];
  }
}

function write(chatKey: string, recordings: readonly KeptRecording[]) {
  try {
    if (recordings.length > 0) {
      localStorage.setItem(keyOf(chatKey), JSON.stringify(recordings));
    } else {
      localStorage.removeItem(keyOf(chatKey));
    }
  } catch {
    // Storage full or unavailable: a reload just loses them.
  }
}

export function keepRecording(chatKey: string, recording: KeptRecording) {
  write(chatKey, [
    ...keptRecordings(chatKey).filter(({ id }) => id !== recording.id),
    recording,
  ]);
}

export function forgetRecordings(chatKey: string, ids: readonly string[]) {
  if (ids.length > 0) {
    write(
      chatKey,
      keptRecordings(chatKey).filter(({ id }) => !ids.includes(id)),
    );
  }
}
