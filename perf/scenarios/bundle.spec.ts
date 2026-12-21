import { readdirSync, readFileSync, statSync } from "node:fs";
import { gzipSync } from "node:zlib";
import { test } from "@playwright/test";
import { Cdp, idle, signedInContext } from "../lib/browser.mts";
import { tallyNetwork } from "../lib/load.mts";
import { Recorder } from "../lib/record.mts";
import { readSeed, type SeededChat } from "../lib/seed.mts";
import { packageOf, SourceMap } from "../lib/sourcemap.mts";

/*
 * Scenario 10: first-load JavaScript of three pages (a fresh browser
 * context each: scripts fetched until the page has loaded and gone quiet
 * for two seconds), and the build's largest client chunks with what is in
 * them: by package from the source maps when the build has them, else by
 * fingerprints (strings each library is known to contain).
 */

const FINGERPRINTS: Record<string, RegExp> = {
  katex: /KaTeX parse error|\\\\mathrm|katex-display/,
  shiki: /shiki|tmLanguage|textmate/i,
  mermaid: /mermaid/i,
  streamdown: /streamdown/,
  "micromark/remark": /micromark|mdast/,
  "react-dom": /react-dom|__reactFiber|ReactDOM/,
  "next-intl/icu": /IntlMessageFormat|next-intl|formatjs/,
  "@base-ui": /base-ui|BaseUI/,
  zod: /ZodError|zod/,
  "ai sdk": /ui-message-chunk|UIMessage|experimental_throttle/,
  recharts: /recharts/,
  "better-auth": /better-auth/,
  "lucide-react": /lucide/,
};

test("bundle", async ({ browser }) => {
  const seed = readSeed();
  const recorder = new Recorder("bundle");
  const chat = seed.main.chats.t30 as SeededChat;
  const pages: [string, string][] = [
    ["/", "/"],
    ["/chat/<id>", `/chat/${chat.id}`],
    ["/settings", "/settings"],
  ];
  /** The chat page's scripts: what its first load fetched. */
  let chatScripts: string[] = [];
  for (const [name, url] of pages) {
    const context = await signedInContext(browser, seed.main);
    const page = await context.newPage();
    const cdp = await Cdp.attach(page);
    const tally = await tallyNetwork(cdp);
    await page.goto(url, { waitUntil: "load" });
    await idle(page, 2000);
    const result = tally();
    recorder.add(`${name}: JS requests`, 1, "count", [result.scripts]);
    recorder.add(`${name}: JS transferred`, 1, "bytes", [result.scriptEncoded]);
    recorder.add(`${name}: JS decoded`, 1, "bytes", [result.scriptDecoded]);
    if (name === "/chat/<id>") {
      chatScripts = result.scriptFiles
        .map((script) => new URL(script.url).pathname)
        .filter((path) => path.startsWith("/_next/static/chunks/"))
        .map((path) => path.slice("/_next/static/chunks/".length));
    }
    await context.close();
  }

  // The chat page's largest chunks, read from the build.
  const directory = ".next/static/chunks";
  const chunks = readdirSync(directory)
    .filter((file) => file.endsWith(".js") && chatScripts.includes(file))
    .map((file) => ({ file, size: statSync(`${directory}/${file}`).size }))
    .sort((a, b) => b.size - a.size)
    .slice(0, 12);
  const largest = chunks.map(({ file, size }) => {
    const code = readFileSync(`${directory}/${file}`, "utf8");
    const map = SourceMap.load(`${directory}/${file}`);
    let contents: string[];
    if (map) {
      const byPackage = new Map<string, number>();
      for (const [source, bytes] of map.bytesBySource(code)) {
        const name = packageOf(source);
        byPackage.set(name, (byPackage.get(name) ?? 0) + bytes);
      }
      contents = [...byPackage]
        .sort((a, b) => b[1] - a[1])
        .slice(0, 6)
        .map(([name, bytes]) => `${name} ${Math.round(bytes / 1024)} kB`);
    } else {
      contents = Object.entries(FINGERPRINTS)
        .filter(([, pattern]) => pattern.test(code))
        .map(([name]) => name);
    }
    return {
      file,
      bytes: size,
      gzip: gzipSync(code).length,
      contents,
      source: map ? "source map" : "fingerprints",
    };
  });
  recorder.add(
    "/chat/<id>: largest chunk",
    1,
    "bytes",
    [chunks[0]?.size ?? 0],
    {
      raw: largest,
      note: largest
        .slice(0, 5)
        .map(
          (chunk) =>
            `${chunk.file} ${Math.round(chunk.bytes / 1024)} kB (${Math.round(chunk.gzip / 1024)} kB gz): ${chunk.contents.join(", ")}`,
        )
        .join("; "),
    },
  );
  recorder.save();
});
