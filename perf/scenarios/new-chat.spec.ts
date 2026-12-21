import { test } from "@playwright/test";
import { database } from "../../e2e/chat-helpers.mts";
import {
  Cdp,
  chatLink,
  delta,
  idle,
  signedInContext,
  waitForChat,
} from "../lib/browser.mts";
import { cpuRates, Recorder, reps } from "../lib/record.mts";
import { readSeed, type SeededChat } from "../lib/seed.mts";
import { allowTurns, followAnswer, send } from "../lib/turns.mts";

/*
 * Scenario 8: "New chat" from an open long thread, from the click to the
 * empty composer ready (the welcome shown, the field visible and empty);
 * and a first message's time to its first text on screen, which the mock
 * model's own pacing dominates (not the app's).
 */

const CASES: [string, number[]][] = [
  // The 1000-message thread at 1x only: leaving it again costs a 4 s
  // switch per round at 1x (16 s at 4x).
  ["t200", [1, 4]],
  ["t1000", [1]],
];

test("new chat", async ({ browser }) => {
  const seed = readSeed();
  const db = await database();
  const context = await signedInContext(browser, seed.main);
  const page = await context.newPage();
  const cdp = await Cdp.attach(page);
  const recorder = new Recorder("new-chat");
  const newChat = page
    .getByRole("button", { name: /^New chat/ })
    .filter({ visible: true })
    .first();

  for (const [key, rates] of CASES) {
    const chat = seed.main.chats[key] as SeededChat;
    const target = { ids: chat.messageIds, endMarker: chat.endMarker };
    await page.goto(`/chat/${chat.id}`);
    await waitForChat(page, target);
    for (const cpu of rates.filter((rate) => cpuRates().includes(rate))) {
      for (let round = 0; round < reps(key === "t200" ? 4 : 3, 2); round++) {
        await cdp.cpu(1);
        if (!page.url().endsWith(chat.id)) {
          await chatLink(page, chat.title).click();
          await waitForChat(page, target);
        }
        await idle(page, 500);
        await cdp.cpu(cpu);
        const before = await cdp.metrics();
        const ms = await newChat.evaluate(
          (element) =>
            new Promise<number>((resolve) => {
              const start = performance.now();
              (element as HTMLElement).click();
              // What is on screen only: a chat left for a new one may stay
              // in the document, hidden (`display: none`).
              const shown = (element: Element) =>
                element.checkVisibility({ visibilityProperty: true });
              const tick = () => {
                const field = [
                  ...document.querySelectorAll<HTMLTextAreaElement>(
                    'textarea[aria-label="Message"]',
                  ),
                ].find(shown);
                const welcome = [...document.querySelectorAll("h1")].some(
                  (heading) =>
                    shown(heading) &&
                    (heading.textContent ?? "").startsWith(
                      "What's on your mind",
                    ),
                );
                if (
                  welcome &&
                  field &&
                  field.value === "" &&
                  ![...document.querySelectorAll("[data-message-id]")].some(
                    shown,
                  )
                ) {
                  requestAnimationFrame(() =>
                    requestAnimationFrame(() =>
                      resolve(performance.now() - start),
                    ),
                  );
                  return;
                }
                requestAnimationFrame(tick);
              };
              requestAnimationFrame(tick);
            }),
        );
        const after = await cdp.metrics();
        recorder.add(`from ${key}: composer ready`, cpu, "ms", [ms]);
        recorder.add(`from ${key}: script (CDP)`, cpu, "ms", [
          delta(before, after).script,
        ]);
      }
    }
  }
  await cdp.cpu(1);

  // First message to first text (1x only).
  for (let round = 0; round < reps(2, 1); round++) {
    await page.goto("/");
    await page.getByRole("textbox", { name: "Message" }).waitFor();
    await idle(page, 800);
    await allowTurns(db, seed.main.userId);
    const sentAt = await send(page, "Hello there");
    const answer = await followAnswer(page);
    recorder.add(
      "first message: first text on screen",
      1,
      "ms",
      [answer.firstText - sentAt],
      {
        note: "mock model pacing dominates; not app-bound",
      },
    );
  }
  recorder.save();
  await context.close();
  await db.end();
});
