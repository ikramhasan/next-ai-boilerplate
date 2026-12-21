import { test } from "@playwright/test";
import { database } from "../e2e/chat-helpers.mts";
import { seed } from "./lib/seed.mts";

/* Seeds the run's users and chats (perf/lib/seed.mts) before any scenario. */

test("seed", async ({ baseURL }) => {
  test.setTimeout(300_000);
  const db = await database();
  try {
    const started = Date.now();
    await seed(db, baseURL ?? "");
    console.info(`perf: seeded in ${Date.now() - started} ms`);
  } finally {
    await db.end();
  }
});
