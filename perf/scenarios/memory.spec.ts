import { test } from "@playwright/test";
import {
  Cdp,
  chatLink,
  idle,
  signedInContext,
  waitForChat,
} from "../lib/browser.mts";
import { Recorder, reps } from "../lib/record.mts";
import { readSeed, type SeededChat } from "../lib/seed.mts";

/*
 * Scenario 9: the JavaScript heap (after a forced garbage collection) and
 * the DOM's size: on a small chat, after opening the 1000-message thread,
 * and after switching through ten more chats. Also the elements one
 * message produces, from the 200-message thread. 1x only.
 */

const WALK = [
  "t4",
  "t30",
  "t200",
  "walk0",
  "walk1",
  "walk2",
  "walk3",
  "walk4",
  "walk5",
  "pivot",
];

test("memory", async ({ browser }) => {
  const seed = readSeed();
  const chats = seed.main.chats;
  const recorder = new Recorder("memory");
  for (let round = 0; round < reps(2, 1); round++) {
    const context = await signedInContext(browser, seed.main);
    const page = await context.newPage();
    const cdp = await Cdp.attach(page);
    const open = async (key: string) => {
      const chat = chats[key] as SeededChat;
      await chatLink(page, chat.title).click();
      await waitForChat(page, {
        ids: chat.messageIds,
        endMarker: chat.endMarker,
      });
      await idle(page, 300);
    };
    const measure = async (label: string) => {
      await idle(page, 1000);
      await cdp.gc();
      const metrics = await cdp.metrics();
      const elements = await page.evaluate(
        () => document.getElementsByTagName("*").length,
      );
      recorder.add(`${label}: JS heap`, 1, "MB", [metrics.heap]);
      recorder.add(`${label}: DOM nodes (CDP)`, 1, "count", [metrics.nodes]);
      recorder.add(`${label}: elements in document`, 1, "count", [elements]);
    };
    const pivot = chats.pivot as SeededChat;
    await page.goto(`/chat/${pivot.id}`);
    await waitForChat(page, {
      ids: pivot.messageIds,
      endMarker: pivot.endMarker,
    });
    await measure("small chat");
    await open("t1000");
    await measure("1000-message thread open");
    for (const key of WALK) {
      await open(key);
    }
    await measure("after 10 more chats");
    await open("t200");
    const perMessage = await page.evaluate(() => {
      // The chat on screen only: hidden kept screens (other chats) stay in
      // the document.
      const items = [
        ...document.querySelectorAll<HTMLElement>(
          '[data-slot="message-scroller-content"] > [data-message-id]',
        ),
      ].filter((item) =>
        item
          .closest<HTMLElement>('[data-slot="message-scroller-viewport"]')
          ?.checkVisibility(),
      );
      const count = (role: string) =>
        items
          .filter((item) => item.querySelector(`[data-role="${role}"]`))
          .map((item) => item.getElementsByTagName("*").length);
      return { user: count("user"), assistant: count("assistant") };
    });
    const average = (values: number[]) =>
      values.reduce((sum, value) => sum + value, 0) /
      Math.max(1, values.length);
    recorder.add("elements per assistant message (t200)", 1, "count", [
      average(perMessage.assistant),
    ]);
    recorder.add("elements per user message (t200)", 1, "count", [
      average(perMessage.user),
    ]);
    recorder.add("largest assistant message (t200)", 1, "count", [
      Math.max(...perMessage.assistant),
    ]);
    await context.close();
  }
  recorder.save();
});
