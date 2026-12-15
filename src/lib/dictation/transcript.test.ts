import { describe, expect, it } from "vitest";
import { languageHints } from "./languages";
import { dictationView, needsSpace, spliceDictation } from "./splice";
import {
  applyTokens,
  EMPTY_TRANSCRIPT,
  isMarkerToken,
  settle,
  type TranscriptToken,
} from "./transcript";

const final = (text: string): TranscriptToken => ({ text, is_final: true });
const interim = (text: string): TranscriptToken => ({
  text,
  is_final: false,
});

describe("applyTokens", () => {
  it("appends finals and rebuilds the provisional words every response", () => {
    let transcript = applyTokens(EMPTY_TRANSCRIPT, [
      interim("Can"),
      interim(" you graft"),
    ]);
    expect(transcript).toEqual({ final: "", interim: "Can you graft" });
    transcript = applyTokens(transcript, [
      final("Can"),
      final(" you"),
      interim(" draft"),
    ]);
    expect(transcript).toEqual({ final: "Can you", interim: " draft" });
    // Finals are sent once; a response with none keeps them.
    transcript = applyTokens(transcript, [interim(" draft a")]);
    expect(transcript).toEqual({ final: "Can you", interim: " draft a" });
    transcript = applyTokens(transcript, []);
    expect(transcript).toEqual({ final: "Can you", interim: "" });
  });

  it("never shows the endpoint and finalisation markers", () => {
    const transcript = applyTokens(EMPTY_TRANSCRIPT, [
      final("Hello"),
      final("<end>"),
      final(" there"),
      final("<fin>"),
      interim("<end>"),
    ]);
    expect(transcript).toEqual({ final: "Hello there", interim: "" });
    expect(isMarkerToken("<end>")).toBe(true);
    expect(isMarkerToken("end")).toBe(false);
  });

  it("keeps the language switches the provider spells out", () => {
    const transcript = applyTokens(EMPTY_TRANSCRIPT, [
      { text: "Hello", is_final: true, language: "en" },
      { text: " und", is_final: true, language: "de" },
      { text: " 你好", is_final: false, language: "zh" },
    ]);
    expect(transcript).toEqual({ final: "Hello und", interim: " 你好" });
  });

  it("settles provisional words as final", () => {
    expect(settle({ final: "Hi", interim: " there" })).toEqual({
      final: "Hi there",
      interim: "",
    });
  });
});

describe("languageHints", () => {
  it("takes unique supported primary subtags in order", () => {
    expect(
      languageHints(["en-GB", "en-US", "de", "fr-CA", "xx", "de-AT"]),
    ).toEqual(["en", "de", "fr"]);
  });

  it("maps browser tags Soniox spells differently", () => {
    expect(languageHints(["nb-NO", "nn", "fil-PH", "iw", "in"])).toEqual([
      "no",
      "tl",
      "he",
      "id",
    ]);
  });

  it("sends none when nothing matches, and at most five", () => {
    expect(languageHints(["xx", "tlh"])).toEqual([]);
    expect(languageHints([])).toEqual([]);
    expect(
      languageHints(["en", "de", "fr", "es", "it", "pt", "nl"]),
    ).toHaveLength(5);
  });
});

describe("needsSpace", () => {
  it.each([
    ["Hello", "world", true],
    ["Hello ", "world", false],
    ["Hello\n", "world", false],
    ["", "world", false],
    ["Hello", "", false],
    ["Hello", ", world", false],
    ["Hello", ".", false],
    ["(", "aside", false],
    ["¿", "Qué", false],
    ["你好", "世界", false],
    ["Hello", "世界", false],
    ["東京で", "Meeting", false],
    ["안녕하세요", "감사합니다", true],
    ["مرحبا", "بالعالم", true],
    ["😀", "Hi", true],
  ])("%j + %j → %s", (left, right, expected) => {
    expect(needsSpace(left, right)).toBe(expected);
  });
});

describe("spliceDictation", () => {
  it("joins words with one space on each side", () => {
    expect(spliceDictation("Tell", " them hello", "now")).toEqual({
      value: "Tell them hello now",
      caret: "Tell them hello".length,
    });
  });

  it("adds nothing at the start of an empty field", () => {
    expect(spliceDictation("", " Hello there.", "")).toEqual({
      value: "Hello there.",
      caret: 12,
    });
  });

  it("adds nothing after whitespace or a line break", () => {
    expect(spliceDictation("Hi\n", "Thanks", "").value).toBe("Hi\nThanks");
    expect(spliceDictation("Hi ", " Thanks", " bye").value).toBe(
      "Hi Thanks bye",
    );
  });

  it("does not space before punctuation that follows", () => {
    expect(spliceDictation("Say", " hello", ", then go").value).toBe(
      "Say hello, then go",
    );
  });

  it("keeps CJK unspaced", () => {
    expect(spliceDictation("我想", "去北京", "。").value).toBe("我想去北京。");
  });

  it("leaves the message alone when nothing was said", () => {
    expect(spliceDictation("Hello", "  ", " world")).toEqual({
      value: "Hello world",
      caret: 5,
    });
  });
});

describe("dictationView", () => {
  it("splits settled and provisional words around the caret", () => {
    expect(dictationView("Note:", " buy", " milk", "tomorrow")).toEqual({
      committed: "Note: buy",
      interim: " milk",
      rest: " tomorrow",
    });
  });

  it("shows provisional words alone with the leading space dropped", () => {
    expect(dictationView("", "", " Hello", "")).toEqual({
      committed: "",
      interim: "Hello",
      rest: "",
    });
  });

  it("is the message as it was before any word", () => {
    expect(dictationView("ab", "", "", "cd")).toEqual({
      committed: "ab",
      interim: "",
      rest: "cd",
    });
  });

  it("matches what the splice saves once everything is final", () => {
    const view = dictationView("Hi", " there", "", "friend");
    expect(view.committed + view.interim + view.rest).toBe(
      spliceDictation("Hi", " there", "friend").value,
    );
  });
});
