import { createHash } from "node:crypto";
import { expect, type Page, test } from "@playwright/test";
import type { Client } from "pg";
import { POSTS } from "../src/content/blog/posts.ts";
import { addCookies } from "./admin-helpers.mts";
import { database, signIn } from "./chat-helpers.mts";

/*
 * The public site: the landing page at `/` for visitors only, the blog and
 * the legal pages, and what search engines and agents read of them.
 */

let db: Client;

test.beforeAll(async () => {
  db = await database();
});

test.afterAll(async () => {
  await db.end();
});

const POST = `/blog/${POSTS[0]?.slug}`;
const PAGES = ["/", "/blog", POST, "/privacy", "/terms"];
const MARKDOWN = { accept: "text/markdown" };

function watchConsole(page: Page): string[] {
  const problems: string[] = [];
  page.on("console", (message) => {
    if (message.type() === "error" || message.type() === "warning") {
      problems.push(message.text());
    }
  });
  page.on("pageerror", (error) => problems.push(error.message));
  return problems;
}

test("a visitor reads from the landing page to a post, and can sign up", async ({
  page,
}) => {
  const problems = watchConsole(page);
  await page.goto("/");
  await expect(
    page.getByRole("heading", { level: 1, name: /Ask once/ }),
  ).toBeVisible();
  await page
    .getByRole("navigation", { name: "Main" })
    .getByRole("link", { name: "Blog" })
    .click();
  await expect(
    page.getByRole("heading", { level: 1, name: "Blog" }),
  ).toBeVisible();
  await page.getByRole("link", { name: POSTS[0]?.title ?? "" }).click();
  await expect(page).toHaveURL(new RegExp(`${POST}$`));
  await expect(
    page.getByRole("heading", { level: 1, name: POSTS[0]?.title ?? "" }),
  ).toBeVisible();
  await page.getByRole("link", { name: "Get started" }).click();
  await expect(page).toHaveURL(/\/sign-up$/);
  await expect(page.getByLabel("Email")).toBeVisible();
  expect(problems).toEqual([]);
});

test("someone signed in finds the app at `/`, the site at /welcome", async ({
  page,
  context,
  baseURL,
}) => {
  await addCookies(context, await signIn(db, baseURL ?? "", "public-site"));
  await page.goto("/");
  await expect(page.getByRole("textbox", { name: "Message" })).toBeVisible();
  await page.goto("/welcome");
  await expect(
    page.getByRole("heading", { level: 1, name: /Ask once/ }),
  ).toBeVisible();
});

test("a code block can be copied", async ({ page, context }) => {
  await context.grantPermissions(["clipboard-read", "clipboard-write"]);
  await page.goto(POST);
  await page.locator(".code").first().hover();
  await page.getByRole("button", { name: "Copy code" }).first().click();
  await expect(page.getByRole("button", { name: "Copied" })).toBeVisible();
  const copied = await page.evaluate(() => navigator.clipboard.readText());
  expect(copied).toContain('"use workflow";');
});

test("the site speaks the visitor's language, and can be switched", async ({
  page,
}) => {
  await page.goto("/privacy");
  await page.getByRole("button", { name: "বাংলা" }).click();
  await expect(page.locator("html")).toHaveAttribute("lang", "bn");
  await expect(page.getByRole("link", { name: "শর্তাবলি" })).toBeVisible();
});

test("every page tells search engines and social cards what it is", async ({
  request,
  baseURL,
}) => {
  for (const path of PAGES) {
    const response = await request.get(path);
    const html = await response.text();
    expect(response.headers()["cache-control"], path).toContain("s-maxage");
    // Each header that chooses the answer.
    for (const name of ["Accept", "Cookie", "Accept-Language"]) {
      expect(response.headers().vary?.split(", "), path).toContain(name);
    }
    const url = new URL(path, baseURL).toString();
    expect(html, path).toContain(
      `rel="canonical" href="${path === "/" ? baseURL : url}`,
    );
    expect(html, path).toMatch(/<meta name="description" content="[^"]{40,}"/);
    expect(html, path).toContain('name="robots" content="index, follow');
    const image = /property="og:image" content="([^"]+)"/.exec(html)?.[1];
    const drawn = await request.get(image ?? "");
    expect(drawn.headers()["content-type"], path).toBe("image/png");
    for (const [, json] of html.matchAll(
      /<script type="application\/ld\+json">(.*?)<\/script>/g,
    )) {
      expect(JSON.parse(json ?? "")).toHaveProperty(["@context"]);
    }
  }
  // The app's own pages stay out of search results.
  expect(await (await request.get("/check-email")).text()).toContain(
    'name="robots" content="noindex',
  );
});

test("every page is Markdown for whoever asks", async ({ request }) => {
  for (const path of PAGES) {
    const asked = await request.get(path, { headers: MARKDOWN });
    expect(asked.headers()["content-type"], path).toBe(
      "text/markdown; charset=utf-8",
    );
    expect(asked.headers().vary, path).toContain("Accept");
    const direct = await request.get(path === "/" ? "/index.md" : `${path}.md`);
    expect(await direct.text(), path).toBe(await asked.text());
    expect(direct.headers().link, path).toContain('rel="canonical"');
  }
  // Only the public pages: the app's are for browsers.
  const app = await request.get("/sign-in", { headers: MARKDOWN });
  expect(app.headers()["content-type"]).toContain("text/html");
  for (const missing of ["/blog/nope", "/blog/nope.md", "/settings.md"]) {
    expect((await request.get(missing)).status(), missing).toBe(404);
  }
});

test("agents find what is here, and every link they are given works", async ({
  request,
}) => {
  const home = await request.get("/");
  const targets = [...(home.headers().link ?? "").matchAll(/<([^>]+)>/g)]
    .map(([, target]) => target ?? "")
    .filter((target) => !target.startsWith("/_next/"));
  expect(targets).toContain("/llms.txt");
  expect(targets).toContain("/.well-known/api-catalog");
  for (const target of [...targets, "/feed.xml", "/.well-known/openapi.json"]) {
    expect((await request.get(target)).status(), target).toBe(200);
  }

  const robots = await (await request.get("/robots.txt")).text();
  expect(robots).toContain("Content-Signal:");
  expect(robots).toContain("/sitemap.xml");
  expect(robots).not.toContain("admin");

  const lists = await Promise.all(
    ["/llms.txt", "/sitemap.md", "/sitemap.xml"].map(async (path) =>
      (await request.get(path)).text(),
    ),
  );
  const links = new Set(
    lists.flatMap((list) =>
      [...list.matchAll(/(?:\]\(|<loc>)([^)<]+)/g)].map(([, url]) => url ?? ""),
    ),
  );
  expect(links.size).toBeGreaterThan(POSTS.length);
  for (const link of links) {
    expect((await request.get(link)).status(), link).toBe(200);
  }

  const index = (await (
    await request.get("/.well-known/agent-skills/index.json")
  ).json()) as { skills: { url: string; digest: string }[] };
  for (const { url, digest } of index.skills) {
    const skill = await (await request.get(url)).body();
    expect(digest).toBe(
      `sha256:${createHash("sha256").update(skill).digest("hex")}`,
    );
  }
});

test("agents can search the site", async ({ request }) => {
  const found = await request.get("/.well-known/search?q=server%20crash");
  expect(found.headers()["content-type"]).toContain("text/markdown");
  const body = await found.text();
  expect(body).toMatch(/^# Search results/);
  expect(body).toContain(`${POST}.md`);
  expect((await request.get("/.well-known/search")).status()).toBe(400);
});
