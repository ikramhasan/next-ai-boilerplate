import { describe, expect, it } from "vitest";
import { clock, renderTranscript, type TranscriptToken } from "./transcript";

const say = (
  speaker: string | null,
  startMs: number,
  ...texts: string[]
): TranscriptToken[] =>
  texts.map((text, index) => ({
    text,
    speaker,
    startMs: startMs + index * 100,
  }));

const AUDIO = { kind: "audio", durationMs: 65_000 } as const;

describe("renderTranscript", () => {
  it("starts a paragraph when the speaker changes", () => {
    const { text, silent } = renderTranscript(
      [...say("1", 0, "How", " are", " you?"), ...say("2", 4000, "Fine.")],
      AUDIO,
    );
    expect(silent).toBe(false);
    expect(text).toBe(
      "[Automatic transcript of an audio recording, 1:05 long. It may contain mistakes.]\n\n[0:00] Speaker 1: How are you?\n\n[0:04] Speaker 2: Fine.\n",
    );
  });

  it("names no speaker when there is one voice", () => {
    const { text } = renderTranscript(say("1", 0, "Just", " me."), AUDIO);
    expect(text).toContain("[0:00] Just me.\n");
    expect(text).not.toContain("Speaker");
  });

  it("breaks a long speech at a sentence, in Bengali too", () => {
    const { text } = renderTranscript(
      [
        ...say("1", 0, "প্রথম কথা।"),
        ...say("1", 46_000, " দ্বিতীয়", " কথা"),
        ...say("1", 60_000, " চলছে।"),
      ],
      AUDIO,
    );
    expect(text).toContain("[0:00] প্রথম কথা।\n\n[0:46] দ্বিতীয় কথা চলছে।");
  });

  it("breaks speech without punctuation in the end", () => {
    const tokens = Array.from({ length: 300 }, (_, index) => ({
      text: " word",
      speaker: null,
      startMs: index * 1000,
    }));
    expect(
      renderTranscript(tokens, AUDIO).text.match(/^\[\d+:\d\d\] /gm),
    ).toHaveLength(3);
  });

  it("says when there was nothing to hear, and that a video was not seen", () => {
    expect(renderTranscript([], AUDIO)).toEqual({
      text: "[No speech was found in an audio recording, 1:05 long.]\n",
      silent: true,
    });
    expect(
      renderTranscript(say("1", 0, " ", " "), {
        kind: "video",
        durationMs: null,
      }).silent,
    ).toBe(true);
    expect(
      renderTranscript(say("1", 0, "Hi."), { kind: "video", durationMs: null })
        .text,
    ).toContain("a video recording. It may contain mistakes. Only the sound");
  });

  it("writes times like a player", () => {
    expect([0, 59_999, 60_000, 3_723_000].map(clock)).toEqual([
      "0:00",
      "0:59",
      "1:00",
      "1:02:03",
    ]);
  });
});
