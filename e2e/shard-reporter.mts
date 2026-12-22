import { readFileSync } from "node:fs";
import type {
  FullConfig,
  Reporter,
  Suite,
  TestCase,
  TestRun,
} from "@playwright/test/reporter";
import { balanceShards } from "./shard-balance.mts";

/** A test the timings do not know yet (new or renamed). */
const UNKNOWN_TEST_SECONDS = 5;

const timings = JSON.parse(
  readFileSync(new URL("./timings.json", import.meta.url), "utf8"),
) as Record<string, number>;

/** The key of e2e/timings.json: file, describe blocks, title. */
function timingKey(test: TestCase): string {
  const [, , ...path] = test.titlePath();
  return path.join(" › ");
}

/** The outermost suite whose tests must stay together, else the test. */
function groupOf(test: TestCase, testRun: TestRun): Suite | TestCase {
  let group: Suite | TestCase = test;
  for (
    let suite: Suite | undefined = test.parent;
    suite && (suite.type === "file" || suite.type === "describe");
    suite = suite.parent
  ) {
    if (testRun.mode(suite) !== "parallel") {
      group = suite;
    }
  }
  return group;
}

function keepOwnShard(
  shard: { current: number; total: number },
  suite: Suite,
  testRun: TestRun,
) {
  const groups = new Map<Suite | TestCase, { key: string; seconds: number }>();
  const tests = suite.allTests();
  for (const test of tests) {
    const member = groupOf(test, testRun);
    // Named after its first test, whose id is unique in the run.
    const group = groups.get(member) ?? { key: test.id, seconds: 0 };
    group.seconds += timings[timingKey(test)] ?? UNKNOWN_TEST_SECONDS;
    groups.set(member, group);
  }
  const shardOf = balanceShards([...groups.values()], shard.total);
  testRun.skipSharding();
  for (const [member, { key }] of groups) {
    if (shardOf.get(key) !== shard.current) {
      testRun.exclude(member);
    }
  }
}

/**
 * Splits `--shard=k/n` by how long tests take (e2e/timings.json) instead of
 * by how many there are, so the shards finish together. The timings only
 * decide where a test runs, never whether: stale ones cost time, not tests.
 */
export default class ShardReporter implements Reporter {
  preprocess({
    config,
    suite,
    testRun,
  }: {
    config: FullConfig;
    suite: Suite;
    testRun: TestRun;
  }): Promise<void> {
    if (config.shard) {
      try {
        keepOwnShard(config.shard, suite, testRun);
      } catch (error) {
        // Playwright only logs a reporter's error and runs on, with a split
        // the other shards may not share. Tests could go missing: stop.
        process.stderr.write(`Could not split the tests: ${error}\n`);
        process.exit(1);
      }
    }
    return Promise.resolve();
  }

  printsToStdio() {
    return false;
  }
}
