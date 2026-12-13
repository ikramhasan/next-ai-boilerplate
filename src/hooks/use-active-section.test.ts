import { describe, expect, it } from "vitest";
import { pickActiveSection } from "./use-active-section";

const sections = [
  { id: "intro", top: -400 },
  { id: "setup", top: -20 },
  { id: "usage", top: 10 },
  { id: "faq", top: 300 },
];

describe("pickActiveSection", () => {
  it("picks the last section that reached the offset", () => {
    expect(pickActiveSection(sections, 16, false)).toBe("usage");
    expect(pickActiveSection(sections, 0, false)).toBe("setup");
  });

  it("falls back to the first section before any is reached", () => {
    const below = sections.map((s) => ({ ...s, top: s.top + 1000 }));
    expect(pickActiveSection(below, 16, false)).toBe("intro");
  });

  it("picks the last section at the end of the scroll range", () => {
    expect(pickActiveSection(sections, 16, true)).toBe("faq");
  });

  it("returns undefined without sections", () => {
    expect(pickActiveSection([], 16, false)).toBeUndefined();
  });
});
