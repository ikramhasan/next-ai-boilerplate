/*
 * The transcript as the model reads it: plain text, one paragraph per turn
 * of speech with the time it starts, and who speaks when there is more than
 * one voice. Pure and deterministic. In English, like everything only the
 * model reads.
 */

export interface TranscriptToken {
  text: string;
  startMs: number;
  /** The provider's label ("1", "2"…). */
  speaker: string | null;
}

/** A long turn starts a new paragraph at the first sentence end after this. */
const PARAGRAPH_MS = 45_000;
/** …or anywhere after this, in speech without punctuation. */
const PARAGRAPH_MAX_MS = 120_000;

// Latin, CJK, Arabic, Devanagari and Bengali sentence ends.
const SENTENCE_END = /[.!?…。!?؟।॥]["'”’)\]]*\s*$/u;

/** 0:05, 12:34, 1:02:03. */
export function clock(ms: number): string {
  const seconds = Math.floor(ms / 1000);
  const two = (value: number) => String(value).padStart(2, "0");
  const minutes = Math.floor(seconds / 60);
  return minutes >= 60
    ? `${Math.floor(minutes / 60)}:${two(minutes % 60)}:${two(seconds % 60)}`
    : `${minutes}:${two(seconds % 60)}`;
}

interface Paragraph {
  startMs: number;
  speaker: string | null;
  text: string;
}

function paragraphsOf(tokens: readonly TranscriptToken[]): Paragraph[] {
  const paragraphs: Paragraph[] = [];
  let current: Paragraph | null = null;
  for (const token of tokens) {
    const age: number = current ? token.startMs - current.startMs : 0;
    const full: boolean =
      current !== null &&
      (age > PARAGRAPH_MAX_MS ||
        (age > PARAGRAPH_MS && SENTENCE_END.test(current.text)));
    if (!current || full || token.speaker !== current.speaker) {
      current = { startMs: token.startMs, speaker: token.speaker, text: "" };
      paragraphs.push(current);
    }
    current.text += token.text;
  }
  return paragraphs
    .map((paragraph) => ({
      ...paragraph,
      text: paragraph.text.replace(/\s+/g, " ").trim(),
    }))
    .filter((paragraph) => paragraph.text !== "");
}

export function renderTranscript(
  tokens: readonly TranscriptToken[],
  { kind, durationMs }: { kind: "audio" | "video"; durationMs: number | null },
): { text: string; silent: boolean } {
  const paragraphs = paragraphsOf(tokens);
  const length = durationMs === null ? "" : `, ${clock(durationMs)} long`;
  const source = `${kind === "audio" ? "an audio" : "a video"} recording${length}`;
  if (paragraphs.length === 0) {
    return {
      text: `[No speech was found in ${source}.]\n`,
      silent: true,
    };
  }
  const voices = new Set(paragraphs.map((paragraph) => paragraph.speaker));
  const lines = paragraphs.map(({ startMs, speaker, text }) =>
    voices.size > 1 && speaker !== null
      ? `[${clock(startMs)}] Speaker ${speaker}: ${text}`
      : `[${clock(startMs)}] ${text}`,
  );
  const note =
    kind === "video" ? " Only the sound was read, not the picture." : "";
  return {
    text: `[Automatic transcript of ${source}. It may contain mistakes.${note}]\n\n${lines.join("\n\n")}\n`,
    silent: false,
  };
}
