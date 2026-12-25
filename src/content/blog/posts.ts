/*
 * Every blog post, newest first. To publish one: write
 * `src/content/blog/<slug>.mdx` and add it here. The page, the catalogue,
 * the sitemap, the feed, the social image, llms.txt, search and the
 * Markdown copy all follow. (docs/architecture.md, "The public site", lists
 * what an article can contain.)
 *
 * Pure data: the proxy reads it to tell a post from a 404.
 */

/** `2026-12-24`. */
export type IsoDate = `${number}-${number}-${number}`;

export interface Post {
  /** The file's name and the URL: `/blog/<slug>`. Never change it later. */
  slug: string;
  /** Up to about 60 characters, or search results cut it. */
  title: string;
  /** One or two sentences, up to 160 characters: search results, cards. */
  description: string;
  publishedAt: IsoDate;
  /** Set when the content changed in a way worth a second visit. */
  updatedAt?: IsoDate;
}

export const POSTS: readonly Post[] = [
  {
    slug: "answers-that-survive-a-crash",
    title: "Answers that survive a crash",
    description:
      "Close the tab, lose the connection, or restart the server: the answer still arrives. How a chat turn becomes a durable run.",
    publishedAt: "2026-12-24",
  },
  {
    slug: "asking-before-acting",
    title: "Asking before acting",
    description:
      "An assistant that can change things needs a clear rule for when it asks first. Ours is decided per call, on the server, and never by the model.",
    publishedAt: "2026-12-24",
  },
];

export function findPost(slug: string): Post | undefined {
  return POSTS.find((post) => post.slug === slug);
}
