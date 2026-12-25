/*
 * Billing operations against Creem, through its own CLI (pinned below):
 * what an operator does once per store, and the check that the app and
 * the provider agree.
 *
 *   pnpm billing:provision      create the plans' and credit packs' products in the store the
 *                               key belongs to (test or live); change nothing
 *                               that exists, and say where one does not match
 *   pnpm billing:listen [port]  forward the store's webhooks to a local
 *                               server (`/api/billing/webhook`, port 3000)
 *   pnpm billing:drift          compare every subscription at Creem with
 *                               our database, and the credit ledger (plans'
 *                               months, credit packs) with itself; exit 1
 *                               on any difference
 *
 * - The products come from the plans and packs in the code
 *   (`src/lib/billing/plans.ts`, `packs.ts`, `catalogue.ts`): the one place a price is
 *   written. To copy a test store's products to the live store, Creem's
 *   own `creem catalog promote` does it by `external_id`.
 * - `drift` reads Creem through the CLI, not through the app's client, so
 *   it does not share the app's reading of the API: it is the outside
 *   check on `src/lib/billing/`.
 * - Reads CREEM_API_KEY and DATABASE_URL from the environment, or
 *   `.env.local` when run from a checkout, which is why it reads
 *   `process.env` instead of `src/env.ts`. The key is passed to the CLI in
 *   its environment, never on a command line.
 */
import { spawn, spawnSync } from "node:child_process";
import { existsSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import pg from "pg";
import {
  autoPackProductProblems,
  expectedProduct,
  packProductProblems,
  productProblems,
} from "../src/lib/billing/catalogue.ts";
import {
  CREEM_LIVE_BASE_URL,
  CREEM_TEST_BASE_URL,
} from "../src/lib/billing/limits.ts";
import {
  expectedAutoPackProduct,
  expectedPackProduct,
  PACK_IDS,
} from "../src/lib/billing/packs.ts";
import {
  catalogueProducts,
  planOfExternalId,
} from "../src/lib/billing/plans.ts";

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");

/** Creem's CLI, pinned: its output is what this script parses. */
const CREEM_CLI = "@creem_io/cli@0.14.0";
const TEST_KEY_PREFIX = "creem_test_";
/** The endpoint `listen` keeps for local development. */
const LOCAL_ENDPOINT_NAME = "Local development (CLI)";
/** Period timestamps equal to the second count as the same. */
const SAME_INSTANT_MS = 1000;
/** Statuses in which a subscription is the user's (`types.ts`). */
const LIVE = new Set([
  "active",
  "trialing",
  "scheduled_cancel",
  "past_due",
  "unpaid",
  "paused",
]);

class CliError extends Error {}

function apiKey(): string {
  const key = process.env.CREEM_API_KEY;
  if (!key) {
    throw new CliError("CREEM_API_KEY is not set.");
  }
  return key;
}

const sourceOf = (key: string) =>
  key.startsWith(TEST_KEY_PREFIX) ? "test" : "live";

interface CliResult {
  ok: boolean;
  /** The parsed JSON the CLI printed; null when it printed none. */
  data: unknown;
  /** The HTTP status in the CLI's error, when it failed on one. */
  status: number | null;
  message: string;
}

function parseJson(text: string): unknown {
  try {
    return JSON.parse(text);
  } catch {
    return null;
  }
}

/** Run one CLI command with `--json`; `input` goes to its stdin. */
function creem(args: string[], input?: string): CliResult {
  const run = spawnSync("npx", ["--yes", CREEM_CLI, ...args, "--json"], {
    encoding: "utf8",
    input,
    env: { ...process.env, CREEM_API_KEY: apiKey() },
    maxBuffer: 256 * 1024 * 1024,
  });
  if (run.error) {
    throw new CliError(`Could not run the Creem CLI: ${run.error.message}`);
  }
  const failure = parseJson(run.stderr.trim().split("\n").at(-1) ?? "") as {
    error?: { status?: number | null; message?: string };
  } | null;
  return {
    ok: run.status === 0,
    data: parseJson(run.stdout),
    status: failure?.error?.status ?? null,
    message: failure?.error?.message ?? run.stderr.trim().slice(0, 300),
  };
}

function itemsOf(data: unknown): Record<string, unknown>[] {
  const items = (data as { items?: unknown } | null)?.items;
  return Array.isArray(items) ? (items as Record<string, unknown>[]) : [];
}

/** A product as the CLI prints it, in the API's field names. */
function asApiProduct(product: Record<string, unknown>) {
  return {
    price: Number(product.price),
    currency: String(product.currency),
    billing_type: String(product.billingType),
    billing_period: String(product.billingPeriod),
    status: typeof product.status === "string" ? product.status : undefined,
  };
}

interface Wanted {
  want:
    | ReturnType<typeof expectedProduct>
    | ReturnType<typeof expectedPackProduct>;
  problems: (found: ReturnType<typeof asApiProduct>) => string[];
  /** What the app will not sell while the product does not match. */
  what: string;
}

/** Every product the app sells today: the plans', then the packs'. */
function wantedProducts(): Wanted[] {
  const plans = catalogueProducts()
    .filter((item) => item.current)
    .map((product) => ({
      want: expectedProduct(product),
      problems: (found: ReturnType<typeof asApiProduct>) =>
        productProblems(found, product),
      what: "plan",
    }));
  const packs = PACK_IDS.map((pack) => ({
    want: expectedPackProduct(pack),
    problems: (found: ReturnType<typeof asApiProduct>) =>
      packProductProblems(found, pack),
    what: "credit pack",
  }));
  return [...plans, ...packs];
}

function provision(): boolean {
  let allGood = true;
  for (const { want, problems: problemsOf, what } of wantedProducts()) {
    const created = creem(
      // Create only: a product with this key is never changed from here.
      ["products", "create", "--if-none-match", "*", "--data", "-"],
      JSON.stringify({
        name: want.name,
        description: want.description,
        price: want.price,
        currency: want.currency,
        billingType: want.billing_type,
        // A one-time product takes no period (Creem reports it as `once`).
        ...(want.billing_type === "recurring"
          ? { billingPeriod: want.billing_period }
          : {}),
        taxMode: want.tax_mode,
        taxCategory: want.tax_category,
        externalId: want.external_id,
      }),
    );
    if (created.ok) {
      console.info(`created   ${want.external_id}`);
      continue;
    }
    if (created.status !== 412) {
      allGood = false;
      console.error(`failed    ${want.external_id}: ${created.message}`);
      continue;
    }
    const found = itemsOf(
      creem(["products", "list", "--external-id", want.external_id]).data,
    ).find((item) => item.externalId === want.external_id);
    const problems = found
      ? problemsOf(asApiProduct(found))
      : ["it exists but could not be read back"];
    if (problems.length === 0) {
      console.info(`exists    ${want.external_id}`);
    } else {
      allGood = false;
      console.error(
        `MISMATCH  ${want.external_id}: ${problems.join("; ")}. The app will not sell this ${what} until the product matches (a new price is a new product: see src/lib/billing/plans.ts and packs.ts).`,
      );
    }
  }
  return allGood;
}

/** One request to Creem's API, for what its CLI does not know yet. */
async function creemApi(
  method: "GET" | "POST",
  pathAndQuery: string,
  body?: unknown,
): Promise<{ status: number; data: unknown }> {
  const key = apiKey();
  const base = key.startsWith(TEST_KEY_PREFIX)
    ? CREEM_TEST_BASE_URL
    : CREEM_LIVE_BASE_URL;
  const response = await fetch(new URL(pathAndQuery, base), {
    method,
    headers: {
      "x-api-key": key,
      ...(body
        ? // Create only: a product with this key is never changed from here.
          { "content-type": "application/json", "if-none-match": "*" }
        : {}),
    },
    ...(body ? { body: JSON.stringify(body) } : {}),
    signal: AbortSignal.timeout(20_000),
  });
  return { status: response.status, data: parseJson(await response.text()) };
}

/**
 * The packs' auto top-up products, once CREEM_AUTO_TOP_UP says the store
 * may charge saved cards. Over the API: the pinned CLI drops
 * `top_ups_enabled`, the one thing these products are for.
 */
async function provisionAutoTopUp(): Promise<boolean> {
  let allGood = true;
  for (const pack of PACK_IDS) {
    const { billing_period: _period, ...want } = expectedAutoPackProduct(pack);
    const created = await creemApi("POST", "/v1/products", want);
    if (created.status >= 200 && created.status < 300) {
      console.info(`created   ${want.external_id}`);
      continue;
    }
    if (created.status !== 412) {
      allGood = false;
      const { message } = (created.data ?? {}) as { message?: unknown };
      console.error(
        `failed    ${want.external_id}: ${created.status} ${String(message ?? "")}`,
      );
      continue;
    }
    const listed = await creemApi(
      "GET",
      `/v1/products/search?external_id=${want.external_id}&page_size=20`,
    );
    const found = itemsOf(listed.data).find(
      (item) => item.external_id === want.external_id,
    );
    const problems = found
      ? autoPackProductProblems(
          found as unknown as Parameters<typeof autoPackProductProblems>[0],
          pack,
        )
      : ["it exists but could not be read back"];
    if (problems.length === 0) {
      console.info(`exists    ${want.external_id}`);
    } else {
      allGood = false;
      console.error(`MISMATCH  ${want.external_id}: ${problems.join("; ")}.`);
    }
  }
  return allGood;
}

async function provisionAll(): Promise<boolean> {
  const base = provision();
  const auto =
    process.env.CREEM_AUTO_TOP_UP !== "true" || (await provisionAutoTopUp());
  return base && auto;
}

function listen(port: string): Promise<number> {
  const endpoints = itemsOf(creem(["webhooks", "list", "--all"]).data);
  let endpoint = endpoints.find(
    (item) =>
      item.deliveryMode === "cli" &&
      item.name === LOCAL_ENDPOINT_NAME &&
      item.status === "enabled",
  );
  if (!endpoint) {
    const created = creem([
      "webhooks",
      "create",
      "--name",
      LOCAL_ENDPOINT_NAME,
      "--delivery-mode",
      "cli",
    ]);
    if (!created.ok) {
      throw new CliError(`Could not create the endpoint: ${created.message}`);
    }
    // The answer holds the signing secret; only the id is used here.
    endpoint = { id: (created.data as { id?: unknown } | null)?.id };
  }
  const id = String(endpoint.id);
  const target = `http://localhost:${port}/api/billing/webhook`;
  console.info(
    `Forwarding ${id} to ${target}. The signing secret printed below goes into .env.local as CREEM_WEBHOOK_SECRET (it stays the same for this endpoint).`,
  );
  const child = spawn(
    "npx",
    ["--yes", CREEM_CLI, "listen", "--webhook", id, "--forward-to", target],
    { stdio: "inherit", env: { ...process.env, CREEM_API_KEY: apiKey() } },
  );
  return new Promise((resolve) => {
    child.on("exit", (code) => resolve(code ?? 0));
  });
}

interface OurSubscription {
  subscription_id: string;
  user_id: string;
  plan: string;
  interval: string;
  status: string;
  current_period_start: Date;
  current_period_end: Date;
}

const sameInstant = (a: Date, b: unknown) =>
  Math.abs(a.getTime() - new Date(String(b)).getTime()) < SAME_INSTANT_MS;

/** How our row differs from the subscription at Creem; empty: it does not. */
function differences(
  ours: OurSubscription,
  theirs: Record<string, unknown>,
): string[] {
  const product = theirs.product as { externalId?: string } | undefined;
  const choice = planOfExternalId(product?.externalId);
  const found: string[] = [];
  if (ours.status !== theirs.status) {
    found.push(`status ${ours.status}, Creem says ${String(theirs.status)}`);
  }
  if (choice?.plan !== ours.plan || choice.interval !== ours.interval) {
    found.push(
      `plan ${ours.plan}/${ours.interval}, Creem says ${product?.externalId ?? "?"}`,
    );
  }
  if (
    !(
      sameInstant(ours.current_period_start, theirs.currentPeriodStartDate) &&
      sameInstant(ours.current_period_end, theirs.currentPeriodEndDate)
    )
  ) {
    found.push(
      `period ${ours.current_period_start.toISOString()} to ${ours.current_period_end.toISOString()}, Creem says ${String(theirs.currentPeriodStartDate)} to ${String(theirs.currentPeriodEndDate)}`,
    );
  }
  return found;
}

/** Ledger rules that must hold whatever happened (see `allowance.ts`). */
const LEDGER_CHECKS: { name: string; sql: string }[] = [
  {
    name: "a month of a plan without exactly one grant",
    sql: `select a.id from billing_allowance a
      left join credit_grant g on g.allowance_id = a.id and g.kind = 'subscription'
      group by a.id having count(g.id) <> 1`,
  },
  {
    name: "a month whose grants do not add up to what it says was granted",
    sql: `select a.id from billing_allowance a
      left join credit_grant g on g.allowance_id = a.id
        and g.kind in ('subscription', 'subscription_topup')
      group by a.id, a.granted_micros
      having coalesce(sum(g.amount_micros), 0) <> a.granted_micros`,
  },
  {
    name: "a closed month whose expiry row does not match what was taken back",
    sql: `select a.id from billing_allowance a
      left join credit_grant g on g.allowance_id = a.id
        and g.kind = 'subscription_expiry'
      where a.settled_at is not null
      group by a.id, a.expired_micros
      having coalesce(-sum(g.amount_micros), 0) <> a.expired_micros`,
  },
  {
    name: "an open month with an expiry row",
    sql: `select a.id from billing_allowance a
      join credit_grant g on g.allowance_id = a.id
        and g.kind = 'subscription_expiry'
      where a.settled_at is null`,
  },
  {
    name: "an open month of a cancelled subscription",
    sql: `select a.id from billing_allowance a
      join billing_subscription s on s.id = a.subscription_id
      where a.settled_at is null and s.status = 'canceled'`,
  },
  {
    name: "a month that was due more than an hour ago and is not settled",
    sql: `select s.id from billing_subscription s
      where s.allowance_due_at < now() - interval '1 hour'`,
  },
  {
    name: "a webhook event that was given up on",
    sql: `select e.event_id as id from billing_event e where e.status = 'failed'`,
  },
  {
    name: "a webhook event still not worked on after a day",
    sql: `select e.event_id as id from billing_event e
      where e.status = 'pending' and e.received_at < now() - interval '1 day'`,
  },
  {
    name: "a paid credit pack without exactly one grant of its credits",
    sql: `select o.id from credit_pack_order o
      left join credit_grant g on g.pack_order_id = o.id and g.kind = 'credit_pack'
      where o.status = 'paid'
      group by o.id, o.credit_micros
      having count(g.id) <> 1 or coalesce(sum(g.amount_micros), 0) <> o.credit_micros`,
  },
  {
    name: "credits granted for a credit pack that is not paid",
    sql: `select o.id from credit_pack_order o
      join credit_grant g on g.pack_order_id = o.id
      where o.status <> 'paid'`,
  },
  {
    name: "a credit pack refunded for more than it granted",
    sql: `select o.id from credit_pack_order o
      join credit_grant g on g.pack_order_id = o.id and g.kind = 'credit_pack_refund'
      group by o.id, o.credit_micros
      having -sum(g.amount_micros) > o.credit_micros`,
  },
  {
    name: "a paid automatic purchase without its paid credit pack order",
    sql: `select c.id from auto_top_up_charge c
      left join credit_pack_order o
        on o.auto_charge_id = c.id and o.status = 'paid'
      where c.status = 'paid' and o.id is null`,
  },
  {
    name: "an automatic purchase the provider never settled",
    sql: `select c.id from auto_top_up_charge c where c.status = 'unknown'
      or (c.status = 'open' and c.created_at < now() - interval '1 day')`,
  },
];

type Theirs = Map<string, Record<string, unknown>>;

/** Our rows against Creem's: what differs, and what Creem no longer has. */
function compareOurs(ours: OurSubscription[], theirs: Theirs): string[] {
  const problems: string[] = [];
  for (const row of ours) {
    const subscription = theirs.get(row.subscription_id);
    if (subscription) {
      for (const difference of differences(row, subscription)) {
        problems.push(`${row.subscription_id}: ${difference}`);
      }
    } else if (LIVE.has(row.status)) {
      problems.push(`${row.subscription_id}: live here, unknown at Creem`);
    }
  }
  return problems;
}

/**
 * Whether a subscription at Creem is ours to hold: a plan's product,
 * bought by a user of this database (a store shared with another
 * deployment has others), and live.
 */
function isOurBusiness(
  subscription: Record<string, unknown>,
  users: Set<string>,
): boolean {
  const product = subscription.product as { externalId?: string } | undefined;
  const userId = (subscription.metadata as { userId?: unknown } | null)?.userId;
  return (
    planOfExternalId(product?.externalId) !== null &&
    typeof userId === "string" &&
    users.has(userId) &&
    LIVE.has(String(subscription.status))
  );
}

/** Live subscriptions at Creem that our database has never heard of. */
function missingHere(
  ours: OurSubscription[],
  theirs: Theirs,
  users: Set<string>,
): string[] {
  const held = new Set(ours.map((row) => row.subscription_id));
  return [...theirs]
    .filter(
      ([id, subscription]) =>
        !held.has(id) && isOurBusiness(subscription, users),
    )
    .map(([id]) => `${id}: live at Creem, not in our database`);
}

async function ledgerProblems(client: pg.Client): Promise<string[]> {
  const problems: string[] = [];
  for (const check of LEDGER_CHECKS) {
    const { rows } = await client.query<{ id: string }>(check.sql);
    for (const row of rows) {
      problems.push(`ledger: ${check.name} (${row.id})`);
    }
  }
  return problems;
}

async function drift(): Promise<boolean> {
  const source = sourceOf(apiKey());
  const connectionString = process.env.DATABASE_URL;
  if (!connectionString) {
    throw new CliError("DATABASE_URL is not set.");
  }
  const listed = creem(["subscriptions", "list", "--all"]);
  if (!listed.ok) {
    throw new CliError(`Could not list subscriptions: ${listed.message}`);
  }
  const theirs: Theirs = new Map(
    itemsOf(listed.data).map((item) => [String(item.id), item]),
  );
  const client = new pg.Client({
    connectionString,
    application_name: "billing-cli",
  });
  await client.connect();
  let problems: string[];
  try {
    const { rows: ours } = await client.query<OurSubscription>(
      `select subscription_id, user_id, plan, interval, status,
         current_period_start, current_period_end
       from billing_subscription where source = $1`,
      [source],
    );
    const { rows: users } = await client.query<{ id: string }>(
      `select id from "user"`,
    );
    console.info(
      `${theirs.size} subscription(s) at Creem (${source} store), ${ours.length} here.`,
    );
    problems = [
      ...compareOurs(ours, theirs),
      ...missingHere(ours, theirs, new Set(users.map((row) => row.id))),
      ...(await ledgerProblems(client)),
    ];
  } finally {
    await client.end();
  }
  for (const problem of problems) {
    console.error(`DRIFT  ${problem}`);
  }
  console.info(
    problems.length === 0
      ? "No drift: the database and Creem agree, and the ledger holds."
      : `${problems.length} difference(s).`,
  );
  return problems.length === 0;
}

const USAGE = `Usage:
  node scripts/billing.mts provision
  node scripts/billing.mts listen [port]
  node scripts/billing.mts drift`;

async function main() {
  const [command, argument, ...rest] = process.argv.slice(2);
  // Local runs read .env.local like the app; real variables win over it.
  if (existsSync(path.join(ROOT, ".env.local"))) {
    process.loadEnvFile(path.join(ROOT, ".env.local"));
  }
  if (command === "provision" && argument === undefined) {
    process.exit((await provisionAll()) ? 0 : 1);
  }
  if (command === "drift" && argument === undefined) {
    process.exit((await drift()) ? 0 : 1);
  }
  if (command === "listen" && rest.length === 0) {
    const port = argument ?? "3000";
    if (!/^\d{2,5}$/.test(port)) {
      throw new CliError(USAGE);
    }
    process.exit(await listen(port));
  }
  throw new CliError(USAGE);
}

main().catch((error: unknown) => {
  if (error instanceof CliError) {
    console.error(error.message);
  } else {
    console.error("[billing] failed:", error);
  }
  process.exit(1);
});
