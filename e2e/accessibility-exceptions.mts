/*
 * What the accessibility checks (accessibility.mts) let pass, and why. Fix a
 * problem rather than list it; what is listed is a decision of the design or
 * of a library. Keep each entry as narrow as it can be: never a whole rule.
 */

interface ElementException {
  /** The axe rule. */
  rule: string;
  /** A CSS selector of the element itself, not of something around it. */
  target: string;
  reason: string;
}

export const ELEMENT_EXCEPTIONS: readonly ElementException[] = [
  {
    rule: "aria-required-children",
    target: "[cmdk-list]",
    reason:
      "cmdk puts the line for no results and the separators inside its listbox and sets their roles itself.",
  },
  {
    rule: "scrollable-region-focusable",
    target: "[cmdk-list]",
    reason:
      "The search field keeps the focus and its arrow keys move through the list, which scrolls along.",
  },
  {
    rule: "target-size",
    target: '[data-slot="carousel-dot"]',
    reason:
      "8 px dots by design. WCAG 2.5.8 allows a small target when another control does the same: the arrows beside them.",
  },
  {
    rule: "label-content-name-mismatch",
    target: '[data-slot="prompt-suggestion-item"][data-variant="card"]',
    reason:
      "The card's title is its name and the text under it its description, so it is announced once and briefly; speech input finds it by the title.",
  },
];

interface ContrastException {
  /** The text colours as drawn, light and dark. */
  colors: readonly string[];
  /** The lowest contrast accepted: the same text on a worse background fails. */
  atLeast: number;
  reason: string;
}

export const CONTRAST_EXCEPTIONS: readonly ContrastException[] = [];
