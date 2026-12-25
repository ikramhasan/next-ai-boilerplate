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

// Every story file twice, so that both languages and both themes are checked
// without all four combinations. Its page renders every story inline (full-page
// stories in iframes, whose console output is included). The whole page is
// checked, since an open menu or dialog hangs outside the story: only the
// storyboard's own list of stories is left out.
const LOOKS = [
  { locale: "en", colorScheme: "light", suffix: "" },
  { locale: "bn", colorScheme: "dark", suffix: ", in Bengali and dark" },
] as const;

test.describe("stories", () => {
  // The largest pages hold a dozen full screens in iframes, each checked.
  test.setTimeout(60_000);

  for (const { locale, colorScheme, suffix } of LOOKS) {
    for (const { slug, title } of storyManifest) {
      test(`${title} stories render without console errors${suffix}`, async ({
        page,
        context,
        baseURL,
      }) => {
        const problems = collectProblems(page);
        await context.addCookies([
          { name: "app_locale", value: locale, url: baseURL ?? "" },
        ]);
        await page.emulateMedia({ colorScheme, reducedMotion: "reduce" });

        await openStories(page, slug, title);

        await expect(page.locator("html")).toHaveAttribute("lang", locale);
        await expectAccessible(page, "aside");
        expect(problems).toEqual([]);
      });
    }
  }
});

test("a story renders alone", async ({ page }) => {
  const problems = collectProblems(page);

  await page.goto("/storyboard/view/button?story=variants");
  await expect(page.getByRole("button", { name: "Primary" })).toBeVisible();
  await expect(page.getByRole("navigation", { name: "Stories" })).toHaveCount(
    0,
  );

  expect(problems).toEqual([]);
});
