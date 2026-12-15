import type { UsageDashboardProps } from "@/components/usage/usage-dashboard";
import {
  type UsageRange,
  usageRangeDays,
  usageRangeWindow,
} from "@/components/usage/usage-range";
import type { UsageTotals } from "@/lib/ai/chat/data";

/*
 * Usage page fixtures for the storyboard: model calls generated from a
 * fixed seed and summed exactly like `getUsageSummary`, so the figures,
 * chart, tables and today's spend always agree with each other.
 */

const USD = 1_000_000_000;
/** A fixed "now", so server and browser render the same story. */
const NOW = new Date(Date.UTC(2026, 11, 14, 15));
const DAY_MS = 86_400_000;

interface Call {
  day: string;
  model: string;
  noCache: number;
  cacheRead: number;
  cacheWrite: number;
  output: number;
  reasoning: number;
  costNanoUsd: number | null;
}

interface Profile {
  range: UsageRange;
  /** Days back from today that have calls (0 = today); default all. */
  activeDays?: (back: number) => boolean;
  callsPerDay: [number, number];
  /** Multiplies every token count (heavy usage). */
  scale?: number;
  models: { id: string; weight: number; input: number; output: number }[];
  /** Share of calls with no known price. */
  unpricedShare?: number;
  /** Models whose price is never known. */
  unpricedModels?: string[];
  capUsd?: number;
  /** Overrides today's priced spend, in USD (cap states). */
  todaySpentUsd?: number;
}

const DEFAULT_MODELS = [
  { id: "claude-opus-5-5", weight: 0.5, input: 5, output: 25 },
  { id: "claude-sonnet-5-5", weight: 0.3, input: 3, output: 15 },
  { id: "claude-haiku-5-5", weight: 0.15, input: 1, output: 5 },
  { id: "claude-fable-5-2", weight: 0.05, input: 15, output: 75 },
];

function generator(seed: number) {
  let state = seed;
  const random = () => {
    state = (state * 1_103_515_245 + 12_345) % 2_147_483_648;
    return state / 2_147_483_648;
  };
  const between = (min: number, max: number) =>
    Math.round(min + random() * (max - min));
  return { random, between };
}

type Random = ReturnType<typeof generator>;
type FixtureModel = Profile["models"][number];

function pickModel(models: FixtureModel[], { random }: Random) {
  let roll = random();
  return (
    models.find((entry) => {
      roll -= entry.weight;
      return roll <= 0;
    }) ?? models[0]
  );
}

function makeCall(
  day: string,
  model: FixtureModel,
  profile: Profile,
  { random, between }: Random,
): Call {
  const scale = profile.scale ?? 1;
  const turn = between(1, 10);
  const noCache = between(40, 900) * scale;
  const cacheRead =
    (turn > 1 ? between(4_000, 40_000) * Math.min(turn, 5) : 0) * scale;
  const cacheWrite = between(300, turn > 1 ? 3_000 : 16_000) * scale;
  const reasoning = between(0, 2_500) * scale;
  const output = reasoning + between(150, 2_000) * scale;
  const unpriced =
    profile.unpricedModels?.includes(model.id) ||
    random() < (profile.unpricedShare ?? 0);
  const nano = (tokens: number, usdPerMillion: number) =>
    Math.round((tokens * usdPerMillion * USD) / 1_000_000);
  return {
    day,
    model: model.id,
    noCache,
    cacheRead,
    cacheWrite,
    output,
    reasoning,
    costNanoUsd: unpriced
      ? null
      : nano(noCache, model.input) +
        nano(cacheRead, model.input * 0.1) +
        nano(cacheWrite, model.input * 1.25) +
        nano(output, model.output),
  };
}

function generate(profile: Profile): Call[] {
  const rng = generator(20_261_214);
  const calls: Call[] = [];
  const today = Date.UTC(2026, 11, 14);
  for (let back = usageRangeDays(profile.range) - 1; back >= 0; back--) {
    if (profile.activeDays && !profile.activeDays(back)) {
      continue;
    }
    const day = new Date(today - back * DAY_MS).toISOString().slice(0, 10);
    const count = rng.between(...profile.callsPerDay);
    for (let index = 0; index < count; index++) {
      const model = pickModel(profile.models, rng);
      if (model) {
        calls.push(makeCall(day, model, profile, rng));
      }
    }
  }
  return calls;
}

function sum(calls: Call[]): UsageTotals {
  const totals: UsageTotals = {
    inputTokens: 0,
    inputNoCacheTokens: 0,
    cacheReadTokens: 0,
    cacheWriteTokens: 0,
    outputTokens: 0,
    reasoningTokens: 0,
    totalTokens: 0,
    costNanoUsd: 0,
    cost: 0,
    modelCalls: 0,
    unpricedCalls: 0,
    interruptedCalls: 0,
  };
  for (const call of calls) {
    const input = call.noCache + call.cacheRead + call.cacheWrite;
    totals.inputTokens += input;
    totals.inputNoCacheTokens += call.noCache;
    totals.cacheReadTokens += call.cacheRead;
    totals.cacheWriteTokens += call.cacheWrite;
    totals.outputTokens += call.output;
    totals.reasoningTokens += call.reasoning;
    totals.totalTokens += input + call.output;
    totals.costNanoUsd += call.costNanoUsd ?? 0;
    totals.modelCalls += 1;
    totals.unpricedCalls += call.costNanoUsd === null ? 1 : 0;
  }
  totals.cost = totals.costNanoUsd / USD;
  return totals;
}

function groupBy(calls: Call[], key: (call: Call) => string) {
  const groups = new Map<string, Call[]>();
  for (const call of calls) {
    const list = groups.get(key(call)) ?? [];
    list.push(call);
    groups.set(key(call), list);
  }
  return [...groups];
}

function fixture(profile: Profile): UsageDashboardProps {
  const calls = generate(profile);
  const todayDay = NOW.toISOString().slice(0, 10);
  if (profile.todaySpentUsd !== undefined) {
    // Scale today's priced calls so they add up to the wanted spend.
    const today = calls.filter(
      (call) => call.day === todayDay && call.costNanoUsd !== null,
    );
    const spent = today.reduce(
      (total, call) => total + (call.costNanoUsd ?? 0),
      0,
    );
    const factor = spent > 0 ? (profile.todaySpentUsd * USD) / spent : 0;
    for (const call of today) {
      call.costNanoUsd = Math.round((call.costNanoUsd ?? 0) * factor);
    }
  }
  const totalsToday = sum(calls.filter((call) => call.day === todayDay));
  const window = usageRangeWindow(profile.range, NOW);
  return {
    range: profile.range,
    summary: {
      ...window,
      totals: sum(calls),
      byDay: groupBy(calls, (call) => call.day)
        .sort(([a], [b]) => a.localeCompare(b))
        .map(([day, list]) => ({ ...sum(list), day })),
      byModel: groupBy(calls, (call) => call.model)
        .map(([model, list]) => ({ ...sum(list), model }))
        .sort((a, b) => b.costNanoUsd - a.costNanoUsd),
    },
    today: {
      spentNanoUsd: totalsToday.costNanoUsd,
      capNanoUsd: (profile.capUsd ?? 10) * USD,
      modelCalls: totalsToday.modelCalls,
      unpricedCalls: totalsToday.unpricedCalls,
    },
  };
}

/** A typical month: most days busy, a few quiet, four models. */
export const typicalMonth = fixture({
  range: "30d",
  activeDays: (back) => back % 7 !== 5 && back !== 11,
  callsPerDay: [3, 14],
  models: DEFAULT_MODELS,
  unpricedShare: 0,
});

/** A heavy team account with a raised limit: billions of tokens. */
export const heavyUsage = fixture({
  range: "90d",
  callsPerDay: [80, 160],
  scale: 40,
  models: DEFAULT_MODELS,
  capUsd: 25_000,
  unpricedShare: 0.004,
});

/** The first day: a handful of calls today and nothing before. */
export const singleDay = fixture({
  range: "7d",
  activeDays: (back) => back === 0,
  callsPerDay: [3, 3],
  models: DEFAULT_MODELS.slice(0, 1),
});

/** No calls in the range. */
export const noUsage = fixture({
  range: "30d",
  activeDays: () => false,
  callsPerDay: [0, 0],
  models: DEFAULT_MODELS,
});

/** A model the price catalogue does not know, plus a few stray misses. */
export const unknownPrices = fixture({
  range: "30d",
  callsPerDay: [2, 9],
  models: [
    ...DEFAULT_MODELS.slice(0, 2),
    { id: "claude-preview-2027-01", weight: 0.2, input: 0, output: 0 },
  ],
  unpricedModels: ["claude-preview-2027-01"],
  unpricedShare: 0.05,
});

/** A month where a few answers were stopped mid-call (or a server died). */
export const interruptedCalls: UsageDashboardProps = {
  ...typicalMonth,
  summary: {
    ...typicalMonth.summary,
    totals: { ...typicalMonth.summary.totals, interruptedCalls: 3 },
  },
};

/** Close to today's limit: 88% spent. */
export const nearCap = fixture({
  range: "7d",
  callsPerDay: [6, 12],
  models: DEFAULT_MODELS,
  todaySpentUsd: 8.8,
});

/** Over today's limit: new messages are refused until 00:00 UTC. */
export const atCap = fixture({
  range: "7d",
  callsPerDay: [6, 12],
  models: DEFAULT_MODELS,
  todaySpentUsd: 10.42,
});

/** A month with web search: TinyFish's free requests, counted at $0. */
export const freeToolRequests: UsageDashboardProps = {
  ...typicalMonth,
  summary: {
    ...typicalMonth.summary,
    tools: {
      units: 650,
      costNanoUsd: 0,
      creditMicros: 0,
      byOperation: [
        {
          operation: "tinyfish.search",
          units: 412,
          costNanoUsd: 0,
          creditMicros: 0,
        },
        {
          operation: "tinyfish.fetch",
          units: 238,
          costNanoUsd: 0,
          creditMicros: 0,
        },
      ],
    },
  },
};

/**
 * Credits on, with a paid search provider ($5 per 1,000 searches) next to
 * free fetches: the cost, the credits and the margin include the tools.
 * `acme.search` is not in `TOOL_PRICES`, so it shows as stored.
 */
export const paidToolRequests: UsageDashboardProps = (() => {
  const markup = 1.75;
  const modelCost = typicalMonth.summary.totals.costNanoUsd;
  const searchCost = 1_240 * 5_000_000;
  return {
    ...typicalMonth,
    summary: {
      ...typicalMonth.summary,
      credits: {
        creditMicros: Math.ceil((modelCost * markup) / 10),
        estimatedCostNanoUsd: 0,
      },
      tools: {
        units: 1_771,
        costNanoUsd: searchCost,
        creditMicros: Math.ceil((searchCost * markup) / 10),
        byOperation: [
          {
            operation: "acme.search",
            units: 1_240,
            costNanoUsd: searchCost,
            creditMicros: Math.ceil((searchCost * markup) / 10),
          },
          {
            operation: "tinyfish.fetch",
            units: 531,
            costNanoUsd: 0,
            creditMicros: 0,
          },
        ],
      },
    },
  };
})();
