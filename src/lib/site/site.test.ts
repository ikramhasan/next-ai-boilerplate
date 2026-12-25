import { readdirSync, readFileSync } from "node:fs";
import { describe, expect, it, vi } from "vitest";
import { POSTS } from "@/content/blog/posts";
import { isPagePath } from "@/i18n/page-routes";
import { prefersMarkdown } from "./accept";
import { mdxToMarkdown } from "./mdx-to-markdown";
import { PUBLIC_PATHS, pageOfMarkdownPath } from "./paths";
import { searchSite } from "./search";

vi.mock("server-only", () => ({}));

const read = (path: string) => readFileSync(path, "utf8");

describe("the articles", () => {
  it("lists every post file, and only those", () => {
    const files = readdirSync("src/content/blog")
      .filter((name) => name.endsWith(".mdx"))
      .map((name) => name.slice(0, -4));
    expect(POSTS.map(({ slug }) => slug).sort()).toEqual(files.sort());
  });

  it("are newest first, with lengths search results show whole", () => {
    const dates = POSTS.map(({ publishedAt }) => publishedAt);
    expect(dates).toEqual([...dates].sort().reverse());
    for (const post of POSTS) {
      expect(post.slug).toMatch(/^[a-z0-9]+(?:-[a-z0-9]+)*$/);
      expect(post.title.length, post.title).toBeLessThanOrEqual(60);
      expect(post.description.length, post.slug).toBeLessThanOrEqual(160);
    }
  });

  it("all have a Markdown form, with nothing of the components left", () => {
    for (const file of [
      ...POSTS.map(({ slug }) => `src/content/blog/${slug}.mdx`),
      "src/content/legal/privacy.mdx",
      "src/content/legal/terms.mdx",
      "src/stories/fixtures/formatting.mdx",
    ]) {
      const { markdown, headings } = mdxToMarkdown(read(file));
      expect(headings.length, file).toBeGreaterThan(0);
      expect(markdown, file).not.toMatch(/<\/?[A-Z]|siteConfig|^import /m);
      // An image has no size as Markdown: `<Figure>` does.
      expect(read(file), file).not.toMatch(/!\[/);
    }
  });
});

describe("mdxToMarkdown", () => {
  it("turns components into Markdown and values into text", () => {
    const { markdown, headings } = mdxToMarkdown(
      'import x from "./x.png"\n\n## One `two`\n\n<Callout type="tip">\n  Do *this*.\n</Callout>\n\n<Figure src={x} alt="A chart" />\n\nWrite to {siteConfig.company.name}.{/* no */}',
    );
    expect(headings).toEqual([{ id: "one-two", text: "One two", depth: 2 }]);
    expect(markdown).toBe(
      "## One `two`\n\n> **Tip**\n>\n> Do *this*.\n\n*Image: A chart*\n\nWrite to Next AI Boilerplate.",
    );
  });

  it("refuses what it does not know", () => {
    expect(() => mdxToMarkdown("<Widget />")).toThrow("Widget");
    expect(() => mdxToMarkdown("{siteConfig.nope}")).toThrow("nope");
    expect(() => mdxToMarkdown("{process.exit()}")).toThrow("process");
  });
});

describe("prefersMarkdown", () => {
  it.each([
    ["text/markdown", true],
    ["text/markdown, text/html, */*", true],
    ["text/html;q=0.8, text/markdown;q=0.9", true],
    ["text/html, text/markdown;q=0.5", false],
    ["text/markdown;q=0", false],
    ["text/html,application/xhtml+xml,*/*;q=0.8", false],
    ["*/*", false],
    [null, false],
  ])("%s → %s", (accept, expected) => {
    expect(prefersMarkdown(accept)).toBe(expected);
  });
});

describe("paths", () => {
  it("knows each page's Markdown address", () => {
    expect(pageOfMarkdownPath("/index.md")).toBe("/");
    expect(pageOfMarkdownPath("/blog.md")).toBe("/blog");
    expect(pageOfMarkdownPath("/settings.md")).toBeNull();
    expect(pageOfMarkdownPath("/blog/nope.md")).toBeNull();
    expect(pageOfMarkdownPath("/blog")).toBeNull();
  });

  it("are pages, and an unpublished post is not", () => {
    expect(PUBLIC_PATHS.filter((path) => !isPagePath(path))).toEqual([]);
    expect(isPagePath("/blog/nope")).toBe(false);
  });
});

describe("searchSite", () => {
  const sources = [
    {
      title: "Crashes",
      url: "/a",
      description: "Recovery",
      markdown: "Intro\n\n## Locks\n\nA lock goes stale.\n\n## Cost\n\nWrites.",
    },
    { title: "Terms", url: "/b", description: "Rules", markdown: "A crash." },
  ];

  it("ranks titles first and quotes the section that matched", () => {
    expect(searchSite(sources, "what is a crash").map((r) => r.url)).toEqual([
      "/a",
      "/b",
    ]);
    expect(searchSite(sources, "stale lock")[0]?.excerpt).toBe(
      "## Locks\n\nA lock goes stale.",
    );
  });

  it("finds nothing for nonsense and survives any query", () => {
    expect(searchSite(sources, "zzzz")).toEqual([]);
    expect(searchSite(sources, "((*[\\ ")).toEqual([]);
  });
});
