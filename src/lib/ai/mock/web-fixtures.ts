import type {
  ReadWebPageOutput,
  SearchWebInput,
  SearchWebOutput,
} from "@/lib/ai/tools/schemas";
import { siteOf } from "@/lib/ai/tools/web-urls";

/*
 * What the web tools answer with AI_MOCK=true: fixed results on reserved
 * example domains (RFC 2606), so development and tests never reach TinyFish
 * or the web. Pure and deterministic.
 */

export const MOCK_WEB_RESULTS = [
  {
    title: "Durable execution, explained",
    url: "https://docs.example.com/guides/durable-execution",
    site: "Example Docs",
    snippet:
      "A durable workflow records the result of every step, so after a crash it replays from its history instead of starting over.",
    date: "2026-11-02",
  },
  {
    title: "Postgres as a job queue: what to watch for",
    url: "https://blog.example.org/postgres-job-queue",
    site: "Example Engineering Blog",
    snippet:
      "SKIP LOCKED makes Postgres a dependable queue for moderate volumes. Watch table bloat and keep transactions short.",
    date: "2026-09-18",
  },
  {
    title: "Streaming responses that survive a reload",
    url: "https://www.example.net/articles/resumable-streams",
    site: "example.net",
    snippet:
      "Write every chunk to storage before it reaches the client, and let a reconnecting client replay the log from where it left off.",
  },
  {
    title: "Idempotency keys in practice",
    url: "https://engineering.example.com/idempotency-keys",
    site: "Example Engineering",
    snippet:
      "Claim the key before doing the side effect, and record the result under the same key, so a retry returns the first answer.",
    date: "2026-03-07",
  },
  {
    title: "Retries, timeouts and backoff",
    url: "https://docs.example.com/guides/retries",
    site: "Example Docs",
    snippet:
      "Retry what can succeed later (timeouts, 429s, 5xx) with exponential backoff and jitter; fail fast on everything else.",
  },
] as const satisfies SearchWebOutput["results"];

export function mockSearch(input: SearchWebInput): SearchWebOutput {
  return { query: input.query, results: [...MOCK_WEB_RESULTS] };
}

export function mockPage(url: string): ReadWebPageOutput {
  const known = MOCK_WEB_RESULTS.find((result) => result.url === url);
  const title = known?.title ?? "Example page";
  return {
    url,
    title,
    site: known?.site ?? siteOf(url),
    description: known?.snippet,
    text: `# ${title}\n\n${known?.snippet ?? "This is an example page."}\n\nEvery step's result is stored before the next step starts. After a crash, the runtime loads the history and continues from the first step without a result. See also [retries](https://docs.example.com/guides/retries).`,
    truncated: false,
    links: ["https://docs.example.com/guides/retries"],
  };
}
