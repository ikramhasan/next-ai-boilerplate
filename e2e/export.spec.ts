import { readFile } from "node:fs/promises";
import { expect, type Page, test } from "@playwright/test";
import type { Client } from "pg";
import { database, signIn } from "./chat-helpers.mts";

/*
 * Exporting a chat as Markdown, PDF, Word and HTML from the sidebar's row menu,
 * against the production build with the mock model: the files' names and
 * content, that someone else's chat (or a malformed id, or an unknown
 * format) is refused without a file, and the per-user PDF limit.
 */

test.setTimeout(120_000);

let db: Client;

test.beforeAll(async () => {
  db = await database();
});

test.afterAll(async () => {
  await db.end();
});

const composer = (page: Page) => page.getByRole("textbox", { name: "Message" });
const assistant = (page: Page) =>
  page.locator('[data-role="assistant"]').filter({ visible: true });

function watchConsole(page: Page) {
  const problems: string[] = [];
  page.on("console", (message) => {
    if (message.type() === "error" || message.type() === "warning") {
      problems.push(message.text());
    }
  });
  page.on("pageerror", (error) => problems.push(error.message));
  return problems;
}

async function signedIn(page: Page, baseURL: string, label: string) {
  const session = await signIn(db, baseURL, label);
  await page.context().addCookies(
    session.cookie.split("; ").map((pair) => {
      const index = pair.indexOf("=");
      return {
        name: pair.slice(0, index),
        value: pair.slice(index + 1),
        url: baseURL,
      };
    }),
  );
  return session;
}

async function startChat(page: Page, text: string): Promise<string> {
  await page.goto("/", { waitUntil: "networkidle" });
  await composer(page).fill(text);
  await composer(page).press("Enter");
  // The URL becomes the chat's once the answer starts streaming.
  await expect(page).toHaveURL(/\/chat\/[0-9a-f-]{36}$/, { timeout: 60_000 });
  await expect(assistant(page).last()).toHaveAttribute(
    "data-status",
    "completed",
    { timeout: 60_000 },
  );
  return page.url().split("/").at(-1) ?? "";
}

/** Export the chat titled `title` from its menu; the file's name and bytes. */
async function exportAs(page: Page, title: string, format: string) {
  await page.getByRole("link", { name: title }).hover();
  await page.getByRole("button", { name: `Options for ${title}` }).click();
  await page.getByRole("menuitem", { name: "Export" }).click();
  const downloading = page.waitForEvent("download", { timeout: 60_000 });
  await page.getByRole("menuitem", { name: format, exact: true }).click();
  const download = await downloading;
  return {
    name: download.suggestedFilename(),
    bytes: await readFile(await download.path()),
  };
}

test("export a chat as Markdown, PDF, Word and HTML from its menu", async ({
  page,
  baseURL,
}) => {
  const problems = watchConsole(page);
  await signedIn(page, baseURL ?? "", "export");
  const chatId = await startChat(page, "Export me please");
  await db.query("update chat set title = $1 where id = $2", [
    "Trip: plans/ideas",
    chatId,
  ]);
  await page.reload({ waitUntil: "networkidle" });

  await page.getByRole("link", { name: "Trip: plans/ideas" }).hover();
  await page
    .getByRole("button", { name: "Options for Trip: plans/ideas" })
    .click();
  await page.getByRole("menuitem", { name: "Export" }).click();
  const downloading = page.waitForEvent("download");
  await page.getByRole("menuitem", { name: "Markdown" }).click();
  const download = await downloading;

  expect(download.suggestedFilename()).toBe("Trip plans ideas.md");
  const path = await download.path();
  const markdown = await readFile(path, "utf8");
  expect(markdown.startsWith("# Trip: plans/ideas\n")).toBe(true);
  expect(markdown).toContain("## You\n\nExport me please");
  expect(markdown).toContain("## Assistant\n\n");

  // The PDF is made on the server: a loading toast, then the file.
  await page.getByRole("link", { name: "Trip: plans/ideas" }).hover();
  await page
    .getByRole("button", { name: "Options for Trip: plans/ideas" })
    .click();
  await page.getByRole("menuitem", { name: "Export" }).click();
  const pdfDownloading = page.waitForEvent("download", { timeout: 60_000 });
  await page.getByRole("menuitem", { name: "PDF" }).click();
  const pdf = await pdfDownloading;
  expect(pdf.suggestedFilename()).toBe("Trip plans ideas.pdf");
  const bytes = await readFile(await pdf.path());
  expect(bytes.subarray(0, 5).toString("latin1")).toBe("%PDF-");
  expect(bytes.length).toBeGreaterThan(10_000);
  await expect(page.getByText("Preparing the PDF…")).toHaveCount(0);

  // Word: an Office Open XML file (a zip archive).
  const docx = await exportAs(page, "Trip: plans/ideas", "Word (.docx)");
  expect(docx.name).toBe("Trip plans ideas.docx");
  expect(docx.bytes.subarray(0, 2).toString("latin1")).toBe("PK");

  // HTML: one file, the conversation's text, a policy that runs nothing.
  const html = await exportAs(page, "Trip: plans/ideas", "HTML");
  expect(html.name).toBe("Trip plans ideas.html");
  const text = html.bytes.toString("utf8");
  expect(text).toContain("Content-Security-Policy");
  expect(text).toContain("default-src 'none'");
  expect(text).toContain('<article class="message user">');
  expect(text).toContain("Export me please");
  expect(text).not.toContain("<script");

  await expect(page.getByText("Couldn't export the chat.")).toHaveCount(0);
  expect(problems).toEqual([]);
});

test("someone else's chat, a bad id and an unknown format are refused", async ({
  page,
  baseURL,
}) => {
  await signedIn(page, baseURL ?? "", "export-owner");
  const chatId = await startChat(page, "Mine alone");
  const other = await signIn(db, baseURL ?? "", "export-other");

  const get = (path: string, cookie: string) =>
    fetch(`${baseURL}${path}`, { headers: { cookie } });

  const foreign = await get(
    `/api/chats/${chatId}/export?format=markdown`,
    other.cookie,
  );
  expect(foreign.status).toBe(404);
  expect(foreign.headers.get("content-disposition")).toBeNull();

  const malformed = await get(
    "/api/chats/not-a-chat/export?format=markdown",
    other.cookie,
  );
  expect(malformed.status).toBe(404);

  const format = await get(`/api/chats/${chatId}/export?format=pdf`, "");
  expect(format.status).toBe(401);
  const anonymous = await get(
    `/api/chats/${chatId}/export?format=markdown`,
    "",
  );
  expect(anonymous.status).toBe(401);

  const unknown = await get(
    `/api/chats/${chatId}/export?format=rtf`,
    other.cookie,
  );
  expect(unknown.status).toBe(400);

  const foreignPdf = await get(
    `/api/chats/${chatId}/export?format=pdf`,
    other.cookie,
  );
  expect(foreignPdf.status).toBe(404);
  expect(foreignPdf.headers.get("content-type")).not.toContain("pdf");
});

test("PDF exports are limited per user", async ({ baseURL }) => {
  const session = await signIn(db, baseURL ?? "", "export-limit");
  // Counted before the chat is looked up: a missing chat costs no compile.
  const missing = `${baseURL}/api/chats/${crypto.randomUUID()}/export?format=pdf`;
  const statuses: number[] = [];
  for (let attempt = 0; attempt < 11; attempt++) {
    const response = await fetch(missing, {
      headers: { cookie: session.cookie },
    });
    statuses.push(response.status);
    if (response.status === 429) {
      expect(Number(response.headers.get("retry-after"))).toBeGreaterThan(0);
    }
  }
  expect(statuses.slice(0, 10)).toEqual(Array(10).fill(404));
  expect(statuses[10]).toBe(429);
});
