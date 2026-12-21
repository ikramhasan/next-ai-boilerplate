import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import type { Cdp } from "./browser.mts";
import { SourceMap } from "./sourcemap.mts";

/*
 * CPU profiles (CDP `Profiler`, sampling every 100 µs) and where their
 * time goes: self time by function (mapped back to the module through the
 * build's source maps when it has them) and by category.
 */

interface CallFrame {
  functionName: string;
  url: string;
  lineNumber: number;
  columnNumber: number;
}

interface ProfileNode {
  id: number;
  callFrame: CallFrame;
  children?: number[];
}

export interface CpuProfile {
  nodes: ProfileNode[];
  startTime: number;
  endTime: number;
  samples: number[];
  timeDeltas: number[];
}

export async function startProfile(cdp: Cdp) {
  await cdp.session.send("Profiler.enable");
  await cdp.session.send("Profiler.setSamplingInterval", { interval: 100 });
  await cdp.session.send("Profiler.start");
}

export async function stopProfile(cdp: Cdp): Promise<CpuProfile> {
  const { profile } = await cdp.session.send("Profiler.stop");
  return profile as unknown as CpuProfile;
}

/** Category rules on the original module path (first match wins). */
const CATEGORIES: [string, RegExp][] = [
  [
    "sanitising",
    /rehype-sanitize|hast-util-sanitize|rehype-harden|harden-react-markdown|dompurify/,
  ],
  ["KaTeX / math", /katex|remark-math|@streamdown\/math|markdown-math/],
  [
    "Shiki highlighting",
    /shiki|@shikijs|oniguruma|vscode-textmate|highlighter|use-highlighted-code/,
  ],
  ["Mermaid", /mermaid/],
  ["markdown: streamdown", /node_modules\/streamdown\//],
  [
    "markdown → React elements (hast-util-to-jsx-runtime)",
    /hast-util-to-jsx-runtime/,
  ],
  [
    "class names (tailwind-merge, clsx, cn)",
    /tailwind-merge|clsx|node_modules\/cn\//,
  ],
  [
    "markdown parsing (unified/remark/micromark/rehype/marked)",
    /unified|remark-|remend|mdast-|micromark|rehype-|hast-|unist-|vfile|marked|decode-named-character|property-information|space-separated|comma-separated|html-url-attributes|estree-util|style-to/,
  ],
  [
    "React (render/reconcile/commit)",
    /react-dom|scheduler|node_modules\/react\//,
  ],
  ["AI SDK state", /node_modules\/(ai|@ai-sdk)\//],
  ["next-intl", /next-intl|use-intl|intl-messageformat|@formatjs/],
  ["message scroller (@shadcn/react)", /@shadcn\/react/],
  ["Base UI", /@base-ui/],
  ["local replica (src/lib/sync)", /src\/lib\/sync\//],
  ["our chat components", /src\/components\/(chat|ui)\//],
  ["our other code", /src\//],
  ["Next.js runtime", /next\/dist|node_modules\/next\//],
  ["other packages", /node_modules\//],
];

/**
 * Inclusive groups: a sample counts for a group when any frame on its stack
 * belongs to it (the time spent inside those calls, callees included).
 */
const INCLUSIVE: [string, RegExp][] = [
  [
    "markdown pipeline (streamdown: split, parse, plugins, KaTeX, sanitise, to React elements)",
    /node_modules\/(streamdown|@streamdown|marked|remend|unified|remark-|rehype-|micromark|mdast-|hast-|unist-|vfile|katex)/,
  ],
  [
    "Shiki highlighting (incl. our highlighter.tsx)",
    /shiki|@shikijs|oniguruma|src\/lib\/highlighter/,
  ],
  ["message scroller (@shadcn/react)", /@shadcn\/react/],
  [
    "tool and activity rows (tool-presentation, activity-block, tool-row)",
    /src\/components\/chat\/(tool-|activity-block)/,
  ],
  ["Base UI", /@base-ui/],
  ["next-intl", /next-intl|use-intl|intl-messageformat|@formatjs/],
  ["AI SDK", /node_modules\/(ai|@ai-sdk)\//],
  ["local replica (src/lib/sync)", /src\/lib\/sync\//],
];

export interface FunctionCost {
  name: string;
  module: string;
  category: string;
  selfMs: number;
}

export interface ProfileSummary {
  label: string;
  profiles: number;
  /** Wall time of the profiled window, per profile (ms). */
  wallMs: number;
  /** Sampled time that was not idle, per profile (ms). */
  busyMs: number;
  categories: { category: string; selfMs: number; share: number }[];
  inclusive: { group: string; ms: number; share: number }[];
  functions: FunctionCost[];
  mapped: boolean;
}

/** Fetches a chunk's source map once per run (from the build on disk). */
class Mapper {
  private readonly maps = new Map<string, SourceMap | null>();
  mapped = false;

  locate(frame: CallFrame): { module: string; name: string } {
    const { url, functionName, lineNumber, columnNumber } = frame;
    const path = url.includes("/_next/static/")
      ? `.next/static/${url.slice(url.indexOf("/_next/static/") + 14)}`
      : null;
    if (!path) {
      return { module: url || "(native)", name: functionName || "(anonymous)" };
    }
    if (!this.maps.has(path)) {
      this.maps.set(path, existsSync(path) ? SourceMap.load(path) : null);
    }
    const map = this.maps.get(path);
    const original = map?.lookup(lineNumber, columnNumber);
    if (!original) {
      return {
        module: url.slice(url.lastIndexOf("/") + 1),
        name: functionName || "(anonymous)",
      };
    }
    this.mapped = true;
    const module = original.source
      .replace(
        /^.*?node_modules\/\.pnpm\/[^/]+\/node_modules\//,
        "node_modules/",
      )
      .replace(/^.*?\/(src|node_modules)\//, "$1/")
      .replace(/^\[project\]\//, "");
    return {
      module: `${module}:${original.line}:${original.column}`,
      name: original.name ?? functionName ?? "(anonymous)",
    };
  }
}

function categoryOf(module: string, name: string): string {
  if (name === "(garbage collector)") {
    return "garbage collection";
  }
  if (name === "(program)") {
    return "(program): native work outside JS (parse, style, layout, paint)";
  }
  if (name === "(idle)") {
    return "(idle)";
  }
  if (module === "(native)") {
    return "DOM calls (native; includes style/layout they force)";
  }
  for (const [category, pattern] of CATEGORIES) {
    if (pattern.test(module)) {
      return category;
    }
  }
  return module.includes("_next/static") || module.endsWith(".js")
    ? "unmapped chunk code"
    : "other";
}

/** Self time per node id (ms), from the samples and their time deltas. */
function selfTimes(profile: CpuProfile): Map<number, number> {
  const times = new Map<number, number>();
  for (const [index, id] of profile.samples.entries()) {
    // Each delta is the time before its sample; attribute the next one.
    const next = profile.timeDeltas[index + 1] ?? 0;
    times.set(id, (times.get(id) ?? 0) + next / 1000);
  }
  return times;
}

/** Time per inclusive group (a sample counts once per group on its stack). */
function inclusiveTimes(
  profile: CpuProfile,
  mapper: Mapper,
  totals: Map<string, number>,
) {
  const parents = new Map<number, number>();
  for (const node of profile.nodes) {
    for (const child of node.children ?? []) {
      parents.set(child, node.id);
    }
  }
  const nodes = new Map(profile.nodes.map((node) => [node.id, node]));
  const groupsOf = new Map<number, string | null>();
  const groupOf = (id: number) => {
    if (!groupsOf.has(id)) {
      const node = nodes.get(id);
      const module = node ? mapper.locate(node.callFrame).module : "";
      groupsOf.set(
        id,
        INCLUSIVE.find(([, pattern]) => pattern.test(module))?.[0] ?? null,
      );
    }
    return groupsOf.get(id) ?? null;
  };
  for (const [id, ms] of selfTimes(profile)) {
    if (nodes.get(id)?.callFrame.functionName === "(idle)") {
      continue;
    }
    const seen = new Set<string>();
    for (
      let at: number | undefined = id;
      at !== undefined;
      at = parents.get(at)
    ) {
      const group = groupOf(at);
      if (group) {
        seen.add(group);
      }
    }
    for (const group of seen) {
      totals.set(group, (totals.get(group) ?? 0) + ms);
    }
  }
}

function summarize(
  label: string,
  profiles: { profile: CpuProfile; wallMs: number }[],
): ProfileSummary {
  const mapper = new Mapper();
  const byFunction = new Map<string, FunctionCost>();
  const inclusive = new Map<string, number>();
  let busy = 0;
  for (const { profile } of profiles) {
    inclusiveTimes(profile, mapper, inclusive);
    const nodes = new Map(profile.nodes.map((node) => [node.id, node]));
    for (const [id, ms] of selfTimes(profile)) {
      const node = nodes.get(id);
      if (!node) {
        continue;
      }
      const where = mapper.locate(node.callFrame);
      const category = categoryOf(where.module, node.callFrame.functionName);
      if (category === "(idle)") {
        continue;
      }
      busy += ms;
      const key = `${where.name}@${where.module}`;
      const entry = byFunction.get(key) ?? {
        name: where.name,
        module: where.module,
        category,
        selfMs: 0,
      };
      entry.selfMs += ms;
      byFunction.set(key, entry);
    }
  }
  const count = Math.max(1, profiles.length);
  const functions = [...byFunction.values()]
    .map((entry) => ({ ...entry, selfMs: entry.selfMs / count }))
    .sort((a, b) => b.selfMs - a.selfMs);
  const categories = new Map<string, number>();
  for (const entry of functions) {
    categories.set(
      entry.category,
      (categories.get(entry.category) ?? 0) + entry.selfMs,
    );
  }
  const busyMs = busy / count;
  return {
    label,
    profiles: profiles.length,
    wallMs: profiles.reduce((sum, item) => sum + item.wallMs, 0) / count,
    busyMs,
    categories: [...categories]
      .map(([category, selfMs]) => ({
        category,
        selfMs,
        share: selfMs / Math.max(1, busyMs),
      }))
      .sort((a, b) => b.selfMs - a.selfMs),
    inclusive: [...inclusive]
      .map(([group, ms]) => ({
        group,
        ms: ms / count,
        share: ms / count / Math.max(1, busyMs),
      }))
      .sort((a, b) => b.ms - a.ms),
    functions: functions.slice(0, 40),
    mapped: mapper.mapped,
  };
}

function renderSummary(summary: ProfileSummary): string {
  const lines = [
    `## ${summary.label}`,
    "",
    `${summary.profiles} profile(s); per profile: wall ${summary.wallMs.toFixed(0)} ms, sampled busy ${summary.busyMs.toFixed(0)} ms. ${summary.mapped ? "Frames mapped through source maps." : "No source maps: chunk names only."}`,
    "",
    "| Category | Self ms | Share |",
    "| --- | --: | --: |",
    ...summary.categories.map(
      (item) =>
        `| ${item.category} | ${item.selfMs.toFixed(1)} | ${(item.share * 100).toFixed(1)}% |`,
    ),
    "",
    "| Inclusive: time inside… | ms | Share |",
    "| --- | --: | --: |",
    ...summary.inclusive.map(
      (item) =>
        `| ${item.group} | ${item.ms.toFixed(1)} | ${(item.share * 100).toFixed(1)}% |`,
    ),
    "",
    "| # | Function | Module | Category | Self ms |",
    "| --: | --- | --- | --- | --: |",
    ...summary.functions
      .slice(0, 25)
      .map(
        (item, index) =>
          `| ${index + 1} | \`${item.name}\` | ${item.module} | ${item.category} | ${item.selfMs.toFixed(1)} |`,
      ),
    "",
  ];
  return lines.join("\n");
}

export function saveProfile(
  directory: string,
  name: string,
  profile: CpuProfile,
) {
  mkdirSync(directory, { recursive: true });
  writeFileSync(`${directory}/${name}.cpuprofile`, JSON.stringify(profile));
}

/** One profiled action: its saved profiles, wall times and CDP busy times. */
export interface ProfileGroup {
  label: string;
  files: string[];
  wallMs: number[];
  busy: { script: number; layout: number; style: number; task: number }[];
}

const average = (values: number[]) =>
  values.reduce((sum, value) => sum + value, 0) / Math.max(1, values.length);

/**
 * summary.md and summary.json from the saved profiles (and manifest.json,
 * so `pnpm perf -- --analyze <label>` can redo it after a mapping change).
 */
export function writeReport(
  directory: string,
  label: string,
  groups: ProfileGroup[],
) {
  writeFileSync(`${directory}/manifest.json`, JSON.stringify(groups, null, 1));
  const summaries = groups.map((group) =>
    summarize(
      group.label,
      group.files.map((file, index) => ({
        profile: JSON.parse(
          readFileSync(`${directory}/${file}`, "utf8"),
        ) as CpuProfile,
        wallMs: group.wallMs[index] ?? 0,
      })),
    ),
  );
  const text = [
    `# CPU profiles: ${label}`,
    "",
    "Self time by category and the top 25 functions by self time, averaged per profile. Sampling interval 100 µs. CDP renderer busy time per profile (ms; layout and style recalc are not in the CPU profile's JS frames: they show as `(program)`, or as self time of the DOM call that forced them):",
    "",
    "| Profile | Script | Layout | Style recalc | All tasks |",
    "| --- | --: | --: | --: | --: |",
    ...groups.map(
      (group) =>
        `| ${group.label} | ${average(group.busy.map((busy) => busy.script)).toFixed(0)} | ${average(group.busy.map((busy) => busy.layout)).toFixed(0)} | ${average(group.busy.map((busy) => busy.style)).toFixed(0)} | ${average(group.busy.map((busy) => busy.task)).toFixed(0)} |`,
    ),
    "",
    ...summaries.map(renderSummary),
  ].join("\n");
  writeFileSync(`${directory}/summary.md`, text);
  writeFileSync(
    `${directory}/summary.json`,
    JSON.stringify(summaries, null, 1),
  );
}

/** Redo the report from a directory's saved profiles. */
export function reanalyze(directory: string, label: string) {
  const groups = JSON.parse(
    readFileSync(`${directory}/manifest.json`, "utf8"),
  ) as ProfileGroup[];
  writeReport(directory, label, groups);
}
