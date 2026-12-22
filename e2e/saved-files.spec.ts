import { expect, type Page, test } from "@playwright/test";
import type { Client } from "pg";
import { database, signIn } from "./chat-helpers.mts";

/*
 * Files the model makes (`saveFile`), in a real browser with the mock model
 * and the mock provider: code asks first, then the image stands in the
 * answer's text and another file is a download, both from our own origin,
 * after a reload too.
 */

test.setTimeout(120_000);

let db: Client;

test.beforeAll(async () => {
  db = await database();
});

test.afterAll(async () => {
  await db.end();
});

async function ask(page: Page, baseURL: string | undefined, text: string) {
  const session = await signIn(db, baseURL ?? "", "saved-files");
  await page.context().addCookies(
    session.cookie.split("; ").map((pair) => {
      const index = pair.indexOf("=");
      return {
        name: pair.slice(0, index),
        value: pair.slice(index + 1),
        url: session.baseURL,
      };
    }),
  );
  await page.goto("/", { waitUntil: "networkidle" });
  const composer = page.getByRole("textbox", { name: "Message" });
  await composer.fill(text);
  await composer.press("Enter");
  const request = page.locator('[data-slot="approval-request"]');
  await expect(request).toContainText("Run this code?", { timeout: 60_000 });
  await expect(request).toContainText("upload_local_file");
  await request.getByRole("button", { name: "Run", exact: true }).click();
  await expect(page.getByText("February was the best month.")).toBeVisible({
    timeout: 60_000,
  });
}

test("an image the model made stands in the answer", async ({
  page,
  baseURL,
}) => {
  const problems: string[] = [];
  page.on("console", (message) => {
    if (message.type() === "error") {
      problems.push(message.text());
    }
  });
  await ask(page, baseURL, "Chart my sales mock:image");
  const image = page.getByRole("img", { name: "Monthly sales" });
  const loaded = () =>
    image.evaluate((node) => (node as HTMLImageElement).naturalWidth);
  await expect.poll(loaded).toBe(640);
  expect(await image.getAttribute("src")).toMatch(/^\/api\/attachments\//);
  // The model's thinking before the call is in the same row.
  const row = page
    .locator('[data-slot="activity"]')
    .filter({ hasText: "Saved 1 file" });
  await expect(row).toBeVisible();

  await page.reload({ waitUntil: "networkidle" });
  await expect(row).toBeVisible();
  await expect.poll(loaded).toBe(640);
  await row.getByRole("button", { name: "Saved 1 file" }).click();
  await expect(row).toContainText("Saved Monthly sales.webp");
  await image.hover();
  const download = page.waitForEvent("download");
  await page.getByRole("button", { name: "Download image" }).click();
  expect((await download).suggestedFilename()).toBe("Monthly sales.webp");
  expect(problems).toEqual([]);
});

test("another file is a download chip", async ({ page, baseURL }) => {
  await ask(page, baseURL, "Give me my sales mock:file");
  const chip = page.locator('a[data-slot="message-attachment-file"]');
  await expect(chip).toContainText("Monthly sales.csv");
  const download = page.waitForEvent("download");
  await chip.click();
  expect((await download).suggestedFilename()).toBe("Monthly sales.csv");
});
