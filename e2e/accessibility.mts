import { AxeBuilder } from "@axe-core/playwright";
import { expect, type FrameLocator, type Page } from "@playwright/test";
import {
  CONTRAST_EXCEPTIONS,
  ELEMENT_EXCEPTIONS,
} from "./accessibility-exceptions.mts";

/*
 * Automated accessibility checks (axe-core): WCAG 2.2, levels A and AA. They
 * find what a machine can see (a control without a name, text without enough
 * contrast, roles that do not fit together), not whether a page makes sense
 * to someone who listens to it. Known problems that stay are listed, each
 * with its reason, in accessibility-exceptions.mts.
 */

const WCAG = ["wcag2a", "wcag2aa", "wcag21a", "wcag21aa", "wcag22aa"];

type Violation = Awaited<
  ReturnType<AxeBuilder["analyze"]>
>["violations"][number];
type ViolationNode = Violation["nodes"][number];

/**
 * React has taken over the page's controls. Before that some names are not
 * there yet (Base UI ties a label to its control in the browser), and the
 * check would judge a page nobody uses for more than a moment.
 */
async function hydrated(page: Page) {
  for (const frame of page.frames()) {
    if (
      new URL(frame.url(), page.url()).origin !== new URL(page.url()).origin
    ) {
      continue;
    }
    await frame.waitForFunction(() =>
      [...document.querySelectorAll("a, button, input, textarea")].every(
        (element) =>
          !element.checkVisibility() ||
          Object.keys(element).some((key) => key.startsWith("__reactFiber$")),
      ),
    );
  }
}

/** The longest entrance or fade; anything longer is a clock or a loop. */
const LONGEST_FADE_MS = 2000;

/**
 * Colours halfway through a fade have the contrast of no design. Transitions
 * are switched off, so that one starting during the check (some stories play
 * by themselves) goes straight to its end; entrances get to finish. Animations
 * that repeat, wait or follow the scroll position never do.
 */
async function settled(page: Page) {
  for (const frame of page.frames()) {
    await frame.addStyleTag({
      content: "*, ::before, ::after { transition: none !important }",
    });
    await frame.evaluate(async (longest) => {
      const fades = document
        .getAnimations()
        .filter(
          ({ effect, timeline }) =>
            timeline === document.timeline &&
            Number(effect?.getComputedTiming().endTime) <= longest,
        );
      // Not their `finished` promises: while Playwright records a trace,
      // Chromium leaves some of those pending for good.
      while (fades.some(({ playState }) => playState === "running")) {
        await new Promise((resolve) => setTimeout(resolve, 20));
      }
    }, LONGEST_FADE_MS);
  }
}

interface ContrastData {
  fgColor?: string;
  bgColor?: string;
  contrastRatio?: number;
}

/** Text in a colour of the design whose contrast is known and accepted. */
function isKnownContrast(node: ViolationNode): boolean {
  const {
    fgColor,
    bgColor = "",
    contrastRatio = 0,
  } = (node.any[0]?.data ?? {}) as ContrastData;
  return CONTRAST_EXCEPTIONS.some(
    ({ colors, on, atLeast }) =>
      fgColor !== undefined &&
      colors.includes(fgColor) &&
      (on === undefined || on.includes(bgColor)) &&
      contrastRatio >= atLeast,
  );
}

async function isKnownElement(
  page: Page,
  rule: string,
  node: ViolationNode,
): Promise<boolean> {
  const selectors = ELEMENT_EXCEPTIONS.filter(
    (exception) => exception.rule === rule,
  ).map((exception) => exception.target);
  if (selectors.length === 0) {
    return false;
  }
  const target = selectors.join(", ");
  // What axe saw first: a streaming answer has moved on by now. Its copy
  // shortens long attributes, so an element still there is asked itself.
  const seen = await page.evaluate(
    ([html, selector]) => {
      const template = document.createElement("template");
      template.innerHTML = html;
      return template.content.firstElementChild?.matches(selector) ?? false;
    },
    [node.html, target] as const,
  );
  if (seen) {
    return true;
  }
  // One selector per frame on the way to the element.
  const path = node.target.flat();
  let scope: Page | FrameLocator = page;
  for (const frame of path.slice(0, -1)) {
    scope = scope.frameLocator(frame);
  }
  const element = scope.locator(path.at(-1) ?? "").first();
  return (
    (await element.count()) > 0 &&
    element
      .evaluate((found, selector) => found.matches(selector), target, {
        timeout: 1000,
      })
      .catch(() => false)
  );
}

function describe({ id, help }: Violation, node: ViolationNode): string {
  const { fgColor, bgColor } = (node.any[0]?.data ?? {}) as ContrastData;
  return [
    `${id}: ${help}${fgColor ? ` (text ${fgColor} on ${bgColor})` : ""}`,
    node.target.flat().join(" >>> "),
    node.html.slice(0, 200),
    ...(node.failureSummary ?? "").split("\n"),
  ].join("\n  ");
}

/**
 * Fails with every problem's rule, element and explanation. `without`: a part
 * of the page to leave out.
 */
export async function expectAccessible(page: Page, without?: string) {
  await hydrated(page);
  await settled(page);
  const axe = new AxeBuilder({ page }).options({
    runOnly: { type: "tag", values: WCAG },
    // Leaves out what passed, which nobody reads: a tenth of the time.
    resultTypes: ["violations"],
  });
  if (without) {
    axe.exclude(without);
  }
  const { violations } = await axe.analyze();
  const problems: string[] = [];
  for (const violation of violations) {
    for (const node of violation.nodes) {
      const known =
        (violation.id === "color-contrast" && isKnownContrast(node)) ||
        (await isKnownElement(page, violation.id, node));
      if (!known) {
        problems.push(describe(violation, node));
      }
    }
  }
  expect(problems).toEqual([]);
}
