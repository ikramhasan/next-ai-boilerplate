import { describe, expect, it } from "vitest";
import {
  type BranchTitleFormat,
  branchBase,
  branchTitle,
} from "./branch-title";

const en: BranchTitleFormat = {
  first: (title) => `Branch · ${title}`,
  numbered: (number, title) => `Branch ${number} · ${title}`,
};
const bn: BranchTitleFormat = {
  first: (title) => `শাখা · ${title}`,
  numbered: (number, title) =>
    `শাখা ${new Intl.NumberFormat("bn-BD").format(number)} · ${title}`,
};

const nameOf = (
  title: string,
  taken: string[] = [],
  format: BranchTitleFormat = en,
) => branchTitle(branchBase(title, [en, bn], 120), new Set(taken), format);

describe("a branch's title", () => {
  it("names the first branch, then numbers the next", () => {
    expect(nameOf("Trip")).toBe("Branch · Trip");
    expect(nameOf("Trip", ["Branch · Trip"])).toBe("Branch 2 · Trip");
    expect(nameOf("Trip", ["Branch · Trip", "Branch 2 · Trip"])).toBe(
      "Branch 3 · Trip",
    );
  });

  it("never stacks the word for a branch of a branch", () => {
    expect(nameOf("Branch · Trip", ["Branch · Trip"])).toBe("Branch 2 · Trip");
    expect(
      nameOf("Branch 12 · Trip", ["Branch · Trip", "Branch 12 · Trip"]),
    ).toBe("Branch 2 · Trip");
  });

  it("recognises a branch named in another language", () => {
    expect(nameOf("শাখা ১২ · Trip")).toBe("Branch · Trip");
    expect(nameOf("Branch 2 · Trip", [], bn)).toBe("শাখা · Trip");
  });

  it("keeps a renamed branch's own name", () => {
    expect(nameOf("My plan")).toBe("Branch · My plan");
    expect(nameOf("Branch offices")).toBe("Branch · Branch offices");
  });

  it("keeps the prefix of a title at its limit, and whole characters", () => {
    const title = nameOf("🧭".repeat(60), ["x"]);
    expect(title.length).toBeLessThanOrEqual(120);
    expect(title).toMatch(/^Branch · (?:🧭)+$/u);
  });
});
