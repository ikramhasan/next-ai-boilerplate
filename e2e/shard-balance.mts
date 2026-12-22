/** Tests that must run together on one machine, in order. */
export interface TestGroup {
  key: string;
  seconds: number;
}

/**
 * Deals groups out to `total` shards so that each has about the same work:
 * the longest first, each to the shard with the least so far. Returns the
 * shard (1-based) of every key.
 *
 * Every machine works this out for itself, so the answer depends on nothing
 * but the arguments (not on their order either): each group lands on exactly
 * one shard.
 */
export function balanceShards(
  groups: TestGroup[],
  total: number,
): Map<string, number> {
  const loads = Array.from({ length: total }, () => 0);
  const shardOf = new Map<string, number>();
  const longestFirst = [...groups].sort(
    (a, b) => b.seconds - a.seconds || (a.key < b.key ? -1 : 1),
  );
  for (const { key, seconds } of longestFirst) {
    if (shardOf.has(key)) {
      throw new Error(`Two test groups are called "${key}".`);
    }
    const lightest = loads.indexOf(Math.min(...loads));
    loads[lightest] = (loads[lightest] ?? 0) + seconds;
    shardOf.set(key, lightest + 1);
  }
  return shardOf;
}
