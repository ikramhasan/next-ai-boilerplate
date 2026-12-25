import { expect, type Page, test } from "@playwright/test";
import { storyManifest } from "../src/stories/manifest";
import { expectAccessible } from "./accessibility.mts";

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

/** A story file's page, with full-page stories in their iframes. */
async function openStories(page: Page, slug: string, title: string) {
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
}

// One test per story file: its page renders every story inline (full-page
// stories in iframes, whose console output is included). Opened twice, so
// that both languages and both themes are checked without all four
// combinations: English in light, then Bengali in dark.
for (const { slug, title } of storyManifest) {
  test(`${title} stories render without console errors and are accessible`, async ({
    page,
    context,
    baseURL,
  }) => {
    const problems = collectProblems(page);

    await page.emulateMedia({ colorScheme: "light", reducedMotion: "reduce" });
    await openStories(page, slug, title);
    expect(problems).toEqual([]);
    await expectAccessible(page, "main");

    await context.addCookies([
      { name: "app_locale", value: "bn", url: baseURL ?? "" },
    ]);
    await page.emulateMedia({ colorScheme: "dark", reducedMotion: "reduce" });
    await openStories(page, slug, title);
    await expect(page.locator("html")).toHaveAttribute("lang", "bn");
    expect(problems).toEqual([]);
    await expectAccessible(page, "main");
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
