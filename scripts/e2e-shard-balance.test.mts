import { describe, expect, it } from "vitest";
import { balanceShards, type TestGroup } from "../e2e/shard-balance.mts";

const groups: TestGroup[] = [120, 31, 30, 26, 21, 21, 20, 14, 5, 5, 1, 1].map(
  (seconds, index) => ({ key: `test-${index}`, seconds }),
);

describe("balanceShards", () => {
  it("puts every group on exactly one existing shard", () => {
    for (const total of [1, 2, 5, 20]) {
      const shardOf = balanceShards(groups, total);
      expect([...shardOf.keys()].sort()).toEqual(
        groups.map(({ key }) => key).sort(),
      );
      for (const shard of shardOf.values()) {
        expect(shard).toBeGreaterThanOrEqual(1);
        expect(shard).toBeLessThanOrEqual(total);
      }
    }
  });

  it("gives every machine the same answer, whatever the order", () => {
    const reversed = balanceShards([...groups].reverse(), 4);
    expect(new Map([...reversed].sort())).toEqual(
      new Map([...balanceShards(groups, 4)].sort()),
    );
  });

  it("evens out the time, not the number of tests", () => {
    const loads = [0, 0, 0];
    for (const [key, shard] of balanceShards(groups, 3)) {
      const seconds = groups.find((group) => group.key === key)?.seconds ?? 0;
      loads[shard - 1] = (loads[shard - 1] ?? 0) + seconds;
    }
    // The 120-second test alone is more than a third of the work.
    expect(loads.sort((a, b) => a - b)).toEqual([87, 88, 120]);
  });

  it("refuses two groups with one name", () => {
    const twice = [
      { key: "a", seconds: 1 },
      { key: "a", seconds: 2 },
    ];
    expect(() => balanceShards(twice, 2)).toThrow("Two test groups");
  });
});
