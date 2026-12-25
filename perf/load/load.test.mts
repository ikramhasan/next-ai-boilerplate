import { describe, expect, it } from "vitest";
import type { AnswerSample } from "./client.mts";
import { type Level, problemsOf, summarizeLevel } from "./report.mts";
import { checkTarget } from "./target.mts";

describe("the load test's target", () => {
  it("accepts this machine", () => {
    expect(checkTarget("http://localhost:3943/path")).toBe(
      "http://localhost:3943",
    );
    expect(checkTarget("http://127.0.0.1:3943")).toBe("http://127.0.0.1:3943");
  });

  it("refuses any other machine that is not named exactly", () => {
    for (const target of [
      "https://app.example.com",
      "https://localhost.example.com",
      "http://localhost@app.example.com",
      "http://10.0.0.4:3000",
    ]) {
      expect(() => checkTarget(target)).toThrow("Refusing");
      expect(() => checkTarget(target, "other.example.com")).toThrow(
        "Refusing",
      );
    }
    expect(checkTarget("https://load.example.com", "load.example.com")).toBe(
      "https://load.example.com",
    );
  });

  it("refuses what is not a web address", () => {
    expect(() => checkTarget("localhost")).toThrow("not a URL");
    expect(() => checkTarget("file:///etc/hosts")).toThrow("http");
  });
});

const answer = (overrides: Partial<AnswerSample> = {}): AnswerSample => ({
  ok: true,
  headersMs: 50,
  firstSignMs: 1600,
  firstTextMs: 3500,
  totalMs: 19_000,
  gapsMs: [60, 65, 70],
  ...overrides,
});

const level = (people: number, answers: AnswerSample[]): Level => ({
  people,
  answers,
  machine: [],
  pulls: 0,
  pullFailures: 0,
});

describe("the load test's verdict", () => {
  const alone = summarizeLevel(level(1, [answer()]));

  it("holds while everybody gets what one person gets", () => {
    expect(
      problemsOf(summarizeLevel(level(2, [answer(), answer()])), alone),
    ).toEqual([]);
  });

  it("breaks on a failure, a late first word or a long pause", () => {
    const failed = level(1, [answer({ ok: false, reason: "HTTP 429" })]);
    expect(problemsOf(summarizeLevel(failed), alone)).toEqual([
      "1 failed (HTTP 429)",
    ]);
    const late = level(1, [answer({ firstTextMs: 9500 })]);
    expect(problemsOf(summarizeLevel(late), alone)).toEqual([
      "first text 6.0 s late (p95)",
    ]);
    const paused = level(1, [answer({ gapsMs: [60, 1500] })]);
    expect(problemsOf(summarizeLevel(paused), alone)).toEqual([
      "100% of answers paused over 1 s",
    ]);
  });

  it("leaves an answer without a word out of the timings, not the failures", () => {
    const refused = answer({
      ok: false,
      reason: "HTTP 503",
      firstTextMs: Number.NaN,
      gapsMs: [],
    });
    const summary = summarizeLevel(level(2, [answer(), refused]));
    expect(summary.failed).toBe(1);
    expect(summary.firstText.p95).toBe(3500);
  });
});
