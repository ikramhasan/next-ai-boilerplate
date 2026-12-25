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
    rule: "color-contrast",
    target: "[data-sd-animate]",
    reason:
      "A word of an answer that is still streaming, which fades in as it arrives. The finished answer is plain text and is checked.",
  },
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
    target: '[data-slot="message-attachment-image"][data-more]',
    reason:
      "Shows +1 and says 1 more image: in Bengali the counting suffix is written onto the number, which axe reads as another word.",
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
  /** Only on these backgrounds, for colours ordinary text has as well. */
  on?: readonly string[];
  /** The lowest contrast accepted: the same text on a worse background fails. */
  atLeast: number;
  reason: string;
}

/**
 * The design's own colours, kept as they are until its owner decides
 * otherwise (every one is below the 4.5 of WCAG 1.4.3). A colour that is not
 * here, or one of these on a background that makes it harder to read, fails.
 */
export const CONTRAST_EXCEPTIONS: readonly ContrastException[] = [
  {
    colors: ["#71717a"],
    atLeast: 3.4,
    reason:
      "muted-foreground (secondary text) on the page, on soft fills and in tables. On the page itself it is 4.43 of the 4.5 asked for.",
  },
  {
    colors: ["#fcfcfc"],
    on: ["#0485f7", "#ff383c", "#db3b3e"],
    atLeast: 3.45,
    reason: "text on the primary colour and on red buttons.",
  },
  {
    colors: ["#1e63ae"],
    atLeast: 4.25,
    reason:
      "primary-soft-foreground on its own fill (badges, a chosen range of days).",
  },
  {
    colors: ["#ff383c", "#db3b3e"],
    atLeast: 3.05,
    reason: "danger: error text, light and dark.",
  },
  {
    colors: ["#0485f7"],
    atLeast: 3.05,
    reason: "primary as text: links and mentions.",
  },
  {
    colors: ["#f5a524"],
    atLeast: 2.0,
    reason: "warning as text: a low credit balance.",
  },
  {
    colors: ["#17c964", "#2b7745"],
    atLeast: 2.15,
    reason:
      "success as text and on its soft fill: the elapsed time of a recording, a count in the sidebar.",
  },
  {
    colors: ["#9c9ca2", "#8d8d95", "#8b8b93", "#76767f"],
    atLeast: 2.7,
    reason:
      "muted-foreground at 70 or 80%: a note that is missing, how long something took.",
  },
  {
    colors: ["#b8b8bd", "#5b5b62"],
    atLeast: 1.95,
    reason:
      "Placeholders and disabled fields: half as strong as text on purpose.",
  },
  {
    colors: [
      "#aaaaaf",
      "#696970",
      "#b6b6bb",
      "#5d5d64",
      "#a6a6ab",
      "#626268",
      "#8b8b8d",
      "#7ca98b",
      "#488459",
      "#80ad8f",
      "#4f8b61",
      "#78a1cf",
      "#446ea2",
      "#c98585",
      "#96524f",
      "#b69f81",
      "#9f835b",
      "#707072",
      "#747476",
    ],
    atLeast: 1.9,
    reason:
      "Whatever is dimmed because it is loading, disabled, expired or outside the month: half opacity marks it as not usable yet.",
  },
  {
    colors: [
      "#a5a5ab",
      "#6c6c73",
      "#b3b3b8",
      "#adb3bc",
      "#5b5f6a",
      "#a4a4a9",
      "#535358",
      "#525258",
    ],
    atLeast: 1.85,
    reason:
      "Figures and buttons under an answer (credits, sources, versions): quiet until the pointer or the focus is on them.",
  },
  {
    colors: ["#9f9fa9"],
    atLeast: 3.55,
    reason: "A count on a chosen tab, dark.",
  },
  {
    colors: ["#ffffff"],
    on: ["#00c950", "#2b7fff", "#ad46ff", "#fb2c36"],
    atLeast: 2.2,
    reason:
      "Format badges on file icons: white on the colour the format is known by, 8 px high, next to the file name that says the same.",
  },
  {
    colors: ["#d73a49", "#e36209"],
    atLeast: 2.9,
    reason: "Code: Shiki's github-light colours for keywords and parameters.",
  },
];
