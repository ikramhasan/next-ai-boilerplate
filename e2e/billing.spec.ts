import { expect, type Page, test } from "@playwright/test";
import type { Client } from "pg";
import { addCookies } from "./admin-helpers.mts";
import { database, type Session, signIn } from "./chat-helpers.mts";

/*
 * Billing against the in-process mock provider (CREEM_MOCK=true in
 * playwright.config.ts), in a real browser: choosing a plan goes through
 * the mock's stand-in checkout and back, and the plan and its credits are
 * there on return; a plan is changed (now for an upgrade, at the period's
 * end otherwise), cancelled and resumed; a failed payment, a renewal and a
 * refund show as they would over weeks (the mock's lifecycle route stands
 * in for time). A subscriber buys a credit pack the same way and a refund
 * takes it back. The sidebar offers the plans on the Free plan only, "out
 * of credits" offers them too (a credit pack to a subscriber), the page
 * speaks Bengali, and the webhook route takes nothing that is not signed.
 */

test.setTimeout(120_000);

let db: Client;

test.beforeAll(async () => {
  db = await database();
});

test.afterAll(async () => {
  await db.end();
});

/** Wait for the network to settle: React's handlers are attached. */
const HYDRATED = { waitUntil: "networkidle" } as const;

/** Console errors and page errors, for the tests that must see none. */
function watchConsole(page: Page): string[] {
  const problems: string[] = [];
  page.on("console", (message) => {
    if (message.type() === "error") {
      problems.push(message.text());
    }
  });
  page.on("pageerror", (error) => problems.push(error.message));
  return problems;
}

async function signedIn(
  page: Page,
  baseURL: string | undefined,
  label: string,
): Promise<Session> {
  const session = await signIn(db, baseURL ?? "", label);
  await addCookies(page.context(), session);
  return session;
}

// Visible only: while React reveals a streamed <Suspense> boundary its
// content is in the document twice for a moment.
const plan = (page: Page, id: string) =>
  page.locator(`[data-slot="plan"][data-plan="${id}"]`).filter({
    visible: true,
  });
const currentPlan = (page: Page) =>
  page.locator('[data-slot="billing-plan"]').filter({ visible: true });
const status = (page: Page) =>
  page.locator('[data-slot="billing-status"]').filter({ visible: true });
const meter = (page: Page) =>
  page.locator('[data-slot="credit-meter"]').filter({ visible: true });

/** Choose a plan on the billing page and pay for it at the mock checkout. */
async function subscribe(page: Page, planId: string) {
  await page.goto("/settings/billing", HYDRATED);
  await plan(page, planId).getByRole("button").click();
  await expect(page).toHaveURL(/\/settings\/billing\/mock-checkout\?checkout=/);
  await page.getByRole("button", { name: /^Pay / }).click();
  // Back on the billing page, with the checkout's parameters cleaned away.
  await expect(page).toHaveURL(/\/settings\/billing$/);
  await expect(currentPlan(page)).toBeVisible();
}

/** Move the user's mock subscription one step, as time would. */
async function step(page: Page, baseURL: string | undefined, name: string) {
  const response = await page.request.post("/api/billing/mock", {
    data: { step: name },
    headers: { origin: baseURL ?? "" },
  });
  expect(response.status(), `mock step ${name}`).toBe(200);
}

async function grants(userId: string): Promise<[string, number][]> {
  const result = await db.query<{ kind: string; credits: string }>(
    "select kind, amount_micros / 1000000 as credits from credit_grant where user_id = $1 and kind like 'subscription%' order by id",
    [userId],
  );
  return result.rows.map((row) => [row.kind, Number(row.credits)]);
}

test("a plan is bought at the checkout, and it and its credits are there on return", async ({
  page,
  baseURL,
}) => {
  const problems = watchConsole(page);
  const session = await signedIn(page, baseURL, "billing-buy");
  await page.goto("/settings/billing", HYDRATED);

  // The three plans, monthly first.
  await expect(plan(page, "plus")).toContainText("$20");
  await expect(plan(page, "plus")).toContainText("2,000 credits a month");
  await expect(plan(page, "pro")).toContainText("$100");
  await expect(plan(page, "max")).toContainText("$200");
  // Yearly is ten months' price.
  await page.getByRole("button", { name: /Yearly/ }).click();
  await expect(plan(page, "plus")).toContainText("$200");
  await expect(plan(page, "pro")).toContainText("$1,000");
  await expect(plan(page, "max")).toContainText("$2,000");
  // The offer is on the yearly prices, and only there.
  await expect(plan(page, "plus")).toContainText("2 months free");
  await page.getByRole("button", { name: "Monthly" }).click();
  await expect(plan(page, "plus")).not.toContainText("2 months free");
  await expect(meter(page)).toContainText("Free plan");

  await plan(page, "pro").getByRole("button", { name: "Choose Pro" }).click();
  await expect(page).toHaveURL(/\/settings\/billing\/mock-checkout\?checkout=/);
  await expect(
    page.getByText("$100 / month").filter({ visible: true }),
  ).toBeVisible();
  await page.getByRole("button", { name: "Pay $100" }).click();

  await expect(page).toHaveURL(/\/settings\/billing$/);
  await expect(currentPlan(page)).toHaveText("Pro");
  await expect(status(page)).toContainText("Renews");
  await expect(
    page.getByText("$100 / month").filter({ visible: true }),
  ).toBeVisible();
  // The sidebar knows without a reload: the month's 10,000 on top of the
  // 500 sign-up credits.
  await expect(meter(page)).toContainText("Pro plan");
  await expect(meter(page)).toContainText("10,500 left");
  // No more offer to upgrade there.
  await expect(
    page
      .locator('[data-slot="credit-meter-upgrade"]')
      .filter({ visible: true }),
  ).toHaveCount(0);

  expect(await grants(session.userId)).toEqual([["subscription", 10_000]]);
  // Both of the checkout's webhooks were taken and worked on, once.
  const events = await db.query<{ type: string; status: string }>(
    "select type, status from billing_event where subscription_id = (select subscription_id from billing_subscription where user_id = $1) order by id",
    [session.userId],
  );
  expect(events.rows).toEqual([
    { type: "subscription.paid", status: "processed" },
    { type: "checkout.completed", status: "processed" },
  ]);
  expect(problems).toEqual([]);
});

test("an upgrade happens now, a lower plan waits for the period's end", async ({
  page,
  baseURL,
}) => {
  const problems = watchConsole(page);
  const session = await signedIn(page, baseURL, "billing-change");
  await subscribe(page, "plus");
  await expect(currentPlan(page)).toHaveText("Plus");

  await page.getByRole("button", { name: "Change plan" }).click();
  const dialog = page.getByRole("dialog");
  // The plan they are on says so and cannot be chosen.
  await expect(
    dialog.locator('[data-plan="plus"]').getByRole("button"),
  ).toBeDisabled();
  await expect(dialog.locator('[data-plan="plus"]')).toContainText(
    "Current plan",
  );
  await dialog.getByRole("button", { name: "Choose Max" }).click();
  await expect(dialog.getByText("Upgrade to Max?")).toBeVisible();
  await expect(
    dialog.getByText(
      "You're charged the difference for the rest of this period now.",
    ),
  ).toBeVisible();
  // Back returns to the plans; nothing happened.
  await dialog.getByRole("button", { name: "Back" }).click();
  await dialog.getByRole("button", { name: "Choose Max" }).click();
  await dialog.getByRole("button", { name: "Upgrade" }).click();
  await expect(dialog).toBeHidden();
  await expect(currentPlan(page)).toHaveText("Max");
  await expect(meter(page)).toContainText("Max plan");
  // Topped up for the rest of the month: all but nothing of 18,000.
  const [first, topUp] = await grants(session.userId);
  expect(first).toEqual(["subscription", 2000]);
  expect(topUp?.[0]).toBe("subscription_topup");
  expect(topUp?.[1]).toBeGreaterThanOrEqual(17_990);

  // A lower plan: nothing changes now, and it says when it will.
  await page.getByRole("button", { name: "Change plan" }).click();
  await dialog.getByRole("button", { name: "Choose Pro" }).click();
  await expect(dialog.getByText("Change to Pro?")).toBeVisible();
  await expect(dialog.getByText(/^Your plan changes on /)).toBeVisible();
  await dialog.getByRole("button", { name: "Change plan" }).click();
  await expect(dialog).toBeHidden();
  const pending = page
    .locator('[data-slot="billing-pending"]')
    .filter({ visible: true });
  await expect(pending).toContainText("Changes to Pro on");
  await expect(currentPlan(page)).toHaveText("Max");

  await pending.getByRole("button", { name: "Keep Max" }).click();
  await expect(pending).toHaveCount(0);
  expect(await grants(session.userId)).toHaveLength(2);
  expect(problems).toEqual([]);
});

test("a plan is cancelled at the period's end and resumed before it", async ({
  page,
  baseURL,
}) => {
  const session = await signedIn(page, baseURL, "billing-cancel");
  await subscribe(page, "plus");

  await page.getByRole("button", { name: "More" }).click();
  await page.getByRole("menuitem", { name: "Cancel plan" }).click();
  const dialog = page.getByRole("alertdialog");
  await expect(dialog.getByText("Cancel Plus?")).toBeVisible();
  await expect(
    dialog.getByText(
      /Your plan ends on .+\. Unused plan credits don't carry over\./,
    ),
  ).toBeVisible();
  await dialog.getByRole("button", { name: "Keep plan" }).click();
  await expect(status(page)).toContainText("Renews");

  await page.getByRole("button", { name: "More" }).click();
  await page.getByRole("menuitem", { name: "Cancel plan" }).click();
  await dialog.getByRole("button", { name: "Cancel plan" }).click();
  await expect(status(page)).toContainText("Ends");
  // Paid until then: still the plan, still its credits.
  await expect(currentPlan(page)).toHaveText("Plus");
  await expect(meter(page)).toContainText("Plus plan");
  expect(await grants(session.userId)).toEqual([["subscription", 2000]]);
  // Nothing to change or cancel while it is ending.
  await expect(page.getByRole("button", { name: "Change plan" })).toHaveCount(
    0,
  );

  await page.getByRole("button", { name: "Resume" }).click();
  await expect(status(page)).toContainText("Renews");
  await expect(page.getByRole("button", { name: "Change plan" })).toBeVisible();
});

test("a failed payment, a renewal, a refund and the end show as they happen", async ({
  page,
  baseURL,
}) => {
  const session = await signedIn(page, baseURL, "billing-life");
  await subscribe(page, "plus");

  await step(page, baseURL, "fail-payment");
  await page.reload(HYDRATED);
  await expect(status(page)).toHaveText("Payment failed");
  await expect(page.getByRole("button", { name: "Update card" })).toBeVisible();
  // The month already paid for keeps its credits (and the 500 from
  // signing up are still there).
  await expect(meter(page)).toContainText("2,500 left");

  await step(page, baseURL, "recover");
  await page.reload(HYDRATED);
  await expect(status(page)).toContainText("Renews");

  // A new period: last month's credits are taken back, a full month given.
  await step(page, baseURL, "renew");
  expect(await grants(session.userId)).toEqual([
    ["subscription", 2000],
    ["subscription_expiry", -2000],
    ["subscription", 2000],
  ]);

  // The merchant refunds the period: its credits go, the plan stays.
  await step(page, baseURL, "refund");
  expect((await grants(session.userId)).at(-1)).toEqual([
    "subscription_expiry",
    -2000,
  ]);
  await page.reload(HYDRATED);
  await expect(currentPlan(page)).toHaveText("Plus");

  // Cancelled, and then the period ends: back to the plans.
  await page.getByRole("button", { name: "More" }).click();
  await page.getByRole("menuitem", { name: "Cancel plan" }).click();
  await page
    .getByRole("alertdialog")
    .getByRole("button", { name: "Cancel plan" })
    .click();
  await expect(status(page)).toContainText("Ends");
  await step(page, baseURL, "renew");
  await page.reload(HYDRATED);
  await expect(plan(page, "plus")).toBeVisible();
  await expect(meter(page)).toContainText("Free plan");
});

test("the sidebar offers the plans on the Free plan, and so does running out", async ({
  page,
  baseURL,
}) => {
  const session = await signIn(db, baseURL ?? "", "billing-offer");
  // A sign-up grant of nothing: the account has no credits at all.
  await db.query(
    "insert into credit_grant (user_id, kind, amount_micros) values ($1, 'signup', 0)",
    [session.userId],
  );
  await addCookies(page.context(), session);
  await page.goto("/", HYDRATED);
  await page.getByRole("textbox", { name: "Message" }).fill("Hello");
  await page.getByRole("textbox", { name: "Message" }).press("Enter");
  await expect(page.getByText("You're out of credits")).toBeVisible({
    timeout: 30_000,
  });
  await page
    .locator('[data-kind="out-of-credits"]')
    .getByRole("link", { name: "Upgrade" })
    .click();
  await expect(page).toHaveURL(/\/settings\/billing$/);
  await expect(plan(page, "plus")).toBeVisible();

  await page
    .locator('[data-slot="credit-meter-upgrade"]')
    .filter({ visible: true })
    .click();
  await expect(page).toHaveURL(/\/settings\/billing$/);
  // The tab is there too.
  await expect(
    page.getByRole("link", { name: "Billing", exact: true }),
  ).toHaveAttribute("aria-current", "page");
});

const pack = (page: Page, id: string) =>
  page.locator(`[data-slot="credit-pack"][data-pack="${id}"]`).filter({
    visible: true,
  });

async function packGrants(userId: string): Promise<[string, number][]> {
  const result = await db.query<{ kind: string; credits: string }>(
    "select kind, amount_micros / 1000000 as credits from credit_grant where user_id = $1 and kind like 'credit_pack%' order by id",
    [userId],
  );
  return result.rows.map((row) => [row.kind, Number(row.credits)]);
}

test("a subscriber buys a credit pack, and a refund takes it back", async ({
  page,
  baseURL,
}) => {
  const problems = watchConsole(page);
  const session = await signedIn(page, baseURL, "billing-pack");

  // No plan: no packs.
  await page.goto("/settings/billing", HYDRATED);
  await expect(plan(page, "plus")).toBeVisible();
  await expect(page.locator('[data-slot="credit-pack"]')).toHaveCount(0);

  await subscribe(page, "plus");
  await expect(pack(page, "credits-1000")).toContainText("1,000");
  await expect(pack(page, "credits-1000")).toContainText("$10");
  await expect(pack(page, "credits-10000")).toContainText("$100");

  await pack(page, "credits-5000")
    .getByRole("button", { name: "Buy 5,000 credits for $50" })
    .click();
  await expect(page).toHaveURL(/\/settings\/billing\/mock-checkout\?checkout=/);
  await expect(
    page.getByText("5,000 credits").filter({ visible: true }),
  ).toBeVisible();
  await page.getByRole("button", { name: "Pay $50" }).click();

  // Back: the credits are added once, and the URL is clean again.
  await expect(page.getByText("5,000 credits added")).toBeVisible();
  await expect(page).toHaveURL(/\/settings\/billing$/);
  expect(await packGrants(session.userId)).toEqual([["credit_pack", 5000]]);
  await expect(meter(page)).toContainText("7,500");

  await step(page, baseURL, "refund-pack");
  expect(await packGrants(session.userId)).toEqual([
    ["credit_pack", 5000],
    ["credit_pack_refund", -5000],
  ]);
  expect(problems).toEqual([]);
});

test("a subscriber who runs out is offered credits, not plans", async ({
  page,
  baseURL,
}) => {
  const session = await signedIn(page, baseURL, "billing-pack-offer");
  await subscribe(page, "plus");
  // Everything used: the plan's month and the sign-up grant.
  await db.query(
    "insert into tool_charge (user_id, charge_key, tool_name, operation, units, price_per_thousand_nano_usd, cost_nano_usd, credit_markup_bps, credit_micros) select $1, 'e2e:' || gen_random_uuid(), 'test', 'test', 1, 0, 0, 0, sum(amount_micros) from credit_grant where user_id = $1",
    [session.userId],
  );
  await page.goto("/", HYDRATED);
  await page.getByRole("textbox", { name: "Message" }).fill("Hello");
  await page.getByRole("textbox", { name: "Message" }).press("Enter");
  await expect(page.getByText("You're out of credits")).toBeVisible({
    timeout: 30_000,
  });
  const block = page.locator('[data-kind="out-of-credits"]');
  await expect(block.getByRole("link", { name: "Upgrade" })).toHaveCount(0);
  await block.getByRole("link", { name: "Buy credits" }).click();
  await expect(page).toHaveURL(/\/settings\/billing#credits$/);
  await expect(pack(page, "credits-1000")).toBeVisible();

  await expect(
    page
      .locator('[data-slot="credit-meter-upgrade"]')
      .filter({ visible: true }),
  ).toHaveCount(0);
  await expect(
    page.locator('[data-slot="credit-meter-buy"]').filter({ visible: true }),
  ).toBeVisible();
});

test("nobody pays or steps another user's checkout", async ({
  page,
  baseURL,
  browser,
}) => {
  await signedIn(page, baseURL, "billing-owner");
  await page.goto("/settings/billing", HYDRATED);
  await plan(page, "plus").getByRole("button").click();
  await expect(page).toHaveURL(/mock-checkout\?checkout=/);
  const checkoutUrl = page.url();

  const context = await browser.newContext();
  const other = await context.newPage();
  const stranger = await signedIn(other, baseURL, "billing-stranger");
  await other.goto(checkoutUrl, HYDRATED);
  await expect(other.getByText("This checkout isn't available.")).toBeVisible();
  await expect(other.getByRole("button", { name: /^Pay / })).toHaveCount(0);
  // A hand-made return URL proves nothing either.
  const checkoutId = new URL(checkoutUrl).searchParams.get("checkout") ?? "";
  await other.goto(`/settings/billing?checkout_id=${checkoutId}`, HYDRATED);
  await expect(
    other.getByText("Your payment is still being processed."),
  ).toBeVisible({ timeout: 40_000 });
  expect(await grants(stranger.userId)).toEqual([]);
  // And there is nothing of theirs for the lifecycle route to move.
  const stepped = await other.request.post("/api/billing/mock", {
    data: { step: "renew" },
    headers: { origin: baseURL ?? "" },
  });
  expect(stepped.status()).toBe(409);
  await context.close();
});

test("the billing routes take nothing unsigned, anonymous or cross-origin", async ({
  request,
  baseURL,
  page,
}) => {
  const body = JSON.stringify({
    id: "evt_forged",
    eventType: "subscription.paid",
    object: { id: "sub_forged" },
  });
  const attempts: Record<string, string>[] = [
    {},
    { "creem-signature": "0".repeat(64) },
    { "creem-signature": "not-hex" },
  ];
  for (const headers of attempts) {
    const response = await request.post("/api/billing/webhook", {
      data: body,
      headers: { "content-type": "application/json", ...headers },
    });
    expect(response.status()).toBe(401);
    expect(await response.json()).toEqual({ received: false });
  }
  const stored = await db.query(
    "select 1 from billing_event where event_id = 'evt_forged'",
  );
  expect(stored.rowCount).toBe(0);
  // Too large to be an event at all.
  const huge = await request.post("/api/billing/webhook", {
    data: "x".repeat(300 * 1024),
    headers: { "content-type": "application/json" },
  });
  expect(huge.status()).toBe(413);

  // The lifecycle route: signed in, same origin, or nothing.
  const anonymous = await request.post("/api/billing/mock", {
    data: { step: "renew" },
    headers: { origin: baseURL ?? "" },
  });
  expect(anonymous.status()).toBe(401);
  await signedIn(page, baseURL, "billing-origin");
  const crossOrigin = await page.request.post("/api/billing/mock", {
    data: { step: "renew" },
    headers: { origin: "https://example.com" },
  });
  expect(crossOrigin.status()).toBe(403);

  // Signed out, the page is the sign-in page with the way back.
  const context = await page.context().browser()?.newContext();
  const visitor = await context?.newPage();
  await visitor?.goto("/settings/billing");
  await expect(visitor as Page).toHaveURL(
    /\/sign-in\?next=%2Fsettings%2Fbilling$/,
  );
  await context?.close();
});

test("the billing page speaks Bengali", async ({ page, baseURL }) => {
  const problems = watchConsole(page);
  const session = await signedIn(page, baseURL, "billing-bengali");
  await db.query(`update "user" set locale = 'bn' where id = $1`, [
    session.userId,
  ]);
  await page
    .context()
    .addCookies([{ name: "app_locale", value: "bn", url: session.baseURL }]);
  await page.goto("/settings/billing", HYDRATED);
  await expect(page.locator("html")).toHaveAttribute("lang", "bn");
  await expect(plan(page, "plus")).toContainText("মাসে ২,০০০ ক্রেডিট");
  await expect(plan(page, "plus").getByRole("button")).toHaveText("আপগ্রেড");
  await page.getByRole("button", { name: "বার্ষিক" }).click();
  await expect(plan(page, "plus")).toContainText("২ মাস ফ্রি");
  await page.getByRole("button", { name: "মাসিক" }).click();

  await plan(page, "plus").getByRole("button").click();
  await page.getByRole("button", { name: /পরিশোধ করুন/ }).click();
  await expect(page).toHaveURL(/\/settings\/billing$/);
  await expect(currentPlan(page)).toHaveText("Plus");
  await expect(status(page)).toContainText("নবায়ন হবে");
  await page.getByRole("button", { name: "আরও" }).click();
  await page.getByRole("menuitem", { name: "প্ল্যান বাতিল করুন" }).click();
  await expect(
    page.getByRole("alertdialog").getByText("Plus প্ল্যান বাতিল করবেন?"),
  ).toBeVisible();
  expect(problems).toEqual([]);
});

const topUp = (page: Page) =>
  page.locator("#auto-top-up").filter({ visible: true });

/** Spend the user's credits down to `left`, as answers would. */
async function spendDownTo(userId: string, left: number) {
  await db.query(
    `insert into tool_charge (user_id, charge_key, tool_name, operation, units,
       price_per_thousand_nano_usd, cost_nano_usd, credit_markup_bps, credit_micros)
     select $1::uuid, 'e2e:' || gen_random_uuid(), 'test', 'test', 1, 0, 0, 0,
       (select coalesce(sum(amount_micros), 0) from credit_grant where user_id = $1::uuid)
       - (select coalesce(sum(credit_micros), 0) from charge where user_id = $1::uuid)
       - $2::bigint * 1000000`,
    [userId, left],
  );
}

async function packsOf(userId: string): Promise<number> {
  const result = await db.query<{ packs: string }>(
    "select count(*) as packs from credit_grant where user_id = $1 and kind = 'credit_pack'",
    [userId],
  );
  return Number(result.rows[0]?.packs);
}

test("auto top-up: on by buying a pack, buys the next by itself, stops at a decline, and off in one click", async ({
  page,
  baseURL,
}) => {
  const problems = watchConsole(page);
  const session = await signedIn(page, baseURL, "billing-top-up");
  await subscribe(page, "plus");

  const toggle = topUp(page).getByRole("switch", { name: "Auto top-up" });
  await expect(toggle).not.toBeChecked();
  await toggle.click();
  const dialog = page.getByRole("dialog", { name: "Auto top-up" });
  await expect(dialog).toContainText("You buy the first 1,000 credits now.");
  // A bigger pack brings a level and a limit that fit it.
  await dialog.getByLabel("Buy").click();
  await page.getByRole("option", { name: "5,000 credits for $50" }).click();
  await expect(dialog.getByLabel("Monthly limit, tax included")).toContainText(
    "$100",
  );
  await dialog.getByLabel("Buy").click();
  await page.getByRole("option", { name: "1,000 credits for $10" }).click();
  await dialog.getByRole("button", { name: "Continue to payment" }).click();
  await expect(page).toHaveURL(/\/mock-checkout\?checkout=/);
  await page.getByRole("button", { name: "Pay $10" }).click();

  await expect(page).toHaveURL(/\/settings\/billing$/);
  await expect(toggle).toBeChecked();
  await expect(topUp(page)).toContainText(
    "1,000 credits for $10 when below 250",
  );
  expect(await packsOf(session.userId)).toBe(1);

  await spendDownTo(session.userId, 100);
  await step(page, baseURL, "run-auto-top-ups");
  expect(await packsOf(session.userId)).toBe(2);

  await step(page, baseURL, "card-declines");
  await spendDownTo(session.userId, 100);
  await step(page, baseURL, "run-auto-top-ups");
  expect(await packsOf(session.userId)).toBe(2);
  await page.reload(HYDRATED);
  await expect(topUp(page)).toContainText("Your card was declined");
  await expect(toggle).not.toBeChecked();

  // The card is still saved: no checkout to turn it on again.
  await step(page, baseURL, "card-pays");
  await toggle.click();
  await expect(dialog).toContainText("Your saved card is charged $10");
  await dialog.getByRole("button", { name: "Turn on" }).click();
  await expect(toggle).toBeChecked();
  await expect.poll(() => packsOf(session.userId)).toBe(3);

  await toggle.click();
  await expect(toggle).not.toBeChecked();
  await expect(topUp(page)).toContainText("Off");
  await spendDownTo(session.userId, 100);
  await step(page, baseURL, "run-auto-top-ups");
  expect(await packsOf(session.userId)).toBe(3);
  expect(problems).toEqual([]);
});
