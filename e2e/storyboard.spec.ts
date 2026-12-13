import { expect, type Page, test } from "@playwright/test";
import { storyManifest } from "../src/stories/manifest";

// Requires a build with ENABLE_STORYBOARD=true (see playwright.config.ts and CI).

function collectProblems(page: Page) {
  const problems: string[] = [];
  page.on("console", (message) => {
    if (message.type() === "error" || message.type() === "warning") {
      problems.push(message.text());
    }
  });
  page.on("pageerror", (error) => problems.push(error.message));
  return problems;
}

// One test per story file: its page renders every story inline (full-page
// stories in iframes, whose console output is included).
for (const { slug, title } of storyManifest) {
  test(`${title} stories render without console errors`, async ({ page }) => {
    const problems = collectProblems(page);

    await page.goto(`/storyboard/${slug}`);
    await expect(
      page.getByRole("heading", { level: 1, name: title }),
    ).toBeVisible();
    const frames = page.locator("iframe");
    for (const frame of await frames.all()) {
      await expect(
        frame.contentFrame().locator("body > *").first(),
      ).toBeAttached();
    }

    expect(problems).toEqual([]);
  });
}

test("a story renders alone", async ({ page }) => {
  const problems = collectProblems(page);

  await page.goto("/storyboard/view/button?story=variants");
  await expect(page.getByRole("button", { name: "Primary" })).toBeVisible();
  await expect(page.getByRole("navigation", { name: "Stories" })).toHaveCount(
    0,
  );

  expect(problems).toEqual([]);
});
