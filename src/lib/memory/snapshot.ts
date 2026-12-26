/*
 * The memory snapshot: the text of a user's saved memories as the model
 * reads it, at the start of a user message. Pure and client-safe.
 *
 * The text is stored in the message (`{ type: "data-memory", data: { text } }`)
 * and replayed byte for byte with the history (`history.ts`); it is never
 * rendered again from entries at read time. Changing `memorySnapshotText`
 * changes only snapshots written from then on, never stored ones: stored
 * history must not change by a byte (each thinking signature binds every
 * message before it).
 */

/** The custom part that carries a snapshot (`ChatDataParts.memory`). */
export const MEMORY_PART_TYPE = "data-memory";

export interface MemoryPart {
  type: typeof MEMORY_PART_TYPE;
  data: { text: string };
}

/** An entry as the snapshot shows it. */
interface SnapshotEntry {
  ref: string;
  content: string;
}

/**
 * An entry can never end the block it is in: words after a closing tag would
 * read as the user's own message.
 */
const withoutBlockTags = (content: string) =>
  content.replace(/<(?=\s*\/?\s*saved_memories)/gi, "‹");

/**
 * The snapshot of `entries`, in the order given (the store lists them by
 * `created_at, ref`, so an unchanged memory gives the same text):
 *
 * ```
 * <saved_memories>
 * [k3f9a2] Works as a backend engineer, mostly in Go.
 * </saved_memories>
 * ```
 *
 * and `(none)` as the only line when there are no entries.
 */
export function memorySnapshotText(entries: readonly SnapshotEntry[]): string {
  const lines =
    entries.length === 0
      ? ["(none)"]
      : entries.map(
          (entry) => `[${entry.ref}] ${withoutBlockTags(entry.content)}`,
        );
  return ["<saved_memories>", ...lines, "</saved_memories>"].join("\n");
}

/** Whether a stored part is a snapshot (parts of any shape). */
export function isMemoryPart(part: unknown): part is MemoryPart {
  const loose = part as { type?: unknown; data?: { text?: unknown } } | null;
  return (
    loose?.type === MEMORY_PART_TYPE && typeof loose.data?.text === "string"
  );
}

/** The text of the last snapshot in `messages`, or null when none has one. */
export function lastMemorySnapshot(
  messages: readonly { parts: readonly unknown[] }[],
): string | null {
  for (let index = messages.length - 1; index >= 0; index--) {
    const part = messages[index]?.parts.findLast(isMemoryPart);
    if (part) {
      return part.data.text;
    }
  }
  return null;
}

/**
 * The snapshot to attach to a new user message, or null for none:
 *
 * - no earlier snapshot in the branch: only when the user has a memory
 *   (a user with none never sees an empty block);
 * - an earlier snapshot: only when the current text differs from it (the
 *   `(none)` form included, so the model learns everything was deleted).
 *
 * The model keeps reading the earlier snapshot in the history otherwise, so
 * an unchanged memory costs nothing per turn.
 */
export function memoryPartToAttach(input: {
  previous: string | null;
  entries: readonly SnapshotEntry[];
}): MemoryPart | null {
  const text = memorySnapshotText(input.entries);
  const attach =
    input.previous === null
      ? input.entries.length > 0
      : input.previous !== text;
  return attach ? { type: MEMORY_PART_TYPE, data: { text } } : null;
}
