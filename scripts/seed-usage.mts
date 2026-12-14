/*
 * Seed a few weeks of plausible model usage for one user, so their usage
 * (on their admin page, /admin/users/<id>) has something to show.
 * Development only: it refuses a database that is not on this machine.
 *
 *   pnpm usage:seed you@example.com [days]      (default 45 days)
 *   pnpm usage:seed you@example.com --remove    (delete what it seeded)
 *
 * The user must exist (sign up first). Rows go into one chat titled
 * "Seeded usage"; `--remove` removes them all (deleting the chat alone
 * keeps its model calls, the credit ledger); running it again replaces the
 * previous seed. Costs use approximate list prices, and about 1 call in 40
 * is left unpriced, like a model the price catalogue does not know (its
 * cost is then estimated, as the app does). Every call is charged credits
 * with `chargeMicros` at the markup in force, and the user gets their
 * sign-up credits if they have none yet. Runs on plain Node (type
 * stripping).
 */
import { database } from "../e2e/chat-helpers.mts";
import {
  chargeMicros,
  DEFAULT_CREDIT_MARKUP_BPS,
  DEFAULT_SIGNUP_CREDIT_MICROS,
} from "./credit-math.mts";

const SEED_TITLE = "Seeded usage";
const USD = 1_000_000_000;

/** USD per million tokens: input, output (cache reads 0.1x, writes 1.25x). */
const PRICES = {
  "claude-opus-5-5": { input: 5, output: 25, weight: 0.5 },
  "claude-sonnet-5-5": { input: 3, output: 15, weight: 0.3 },
  "claude-fable-5-2": { input: 15, output: 75, weight: 0.06 },
  "claude-haiku-5-5": { input: 1, output: 5, weight: 0.14 },
} as const;
type Model = keyof typeof PRICES;

const [email, second] = process.argv.slice(2);
if (!email || email.startsWith("-")) {
  console.error("Usage: pnpm usage:seed <email> [days | --remove]");
  process.exit(1);
}
const remove = second === "--remove";
const days = remove ? 0 : Number(second ?? 45);
if (!Number.isInteger(days) || days < 0 || days > 400) {
  console.error("days must be a whole number from 1 to 400");
  process.exit(1);
}

const db = await database();
const host = await db.query<{ host: string | null }>(
  "select inet_server_addr()::text as host",
);
const serverHost = host.rows[0]?.host ?? "local socket";
if (!/^(127\.|::1|172\.|local socket)/.test(serverHost)) {
  console.error(`Refusing to seed a non-local database (${serverHost}).`);
  process.exit(1);
}

const users = await db.query<{ id: string }>(
  'select id from "user" where email = $1',
  [email.toLowerCase()],
);
const userId = users.rows[0]?.id;
if (!userId) {
  console.error(`No user with email ${email}. Sign up first.`);
  process.exit(1);
}

// Model calls outlive their chat (the credit ledger): remove them first.
await db.query(
  "delete from model_call where user_id = $1 and call_key like 'seed:wrun_seed_%'",
  [userId],
);
await db.query("delete from chat where user_id = $1 and title = $2", [
  userId,
  SEED_TITLE,
]);
if (remove) {
  console.info(`Removed seeded usage for ${email}.`);
  await db.end();
  process.exit(0);
}

// Credits as the app would charge them now.
const settings = await db.query<{
  markup: number | null;
  signup: string | null;
}>(
  "select credit_markup_bps as markup, signup_credit_micros as signup from app_setting where id",
);
const markupBps = settings.rows[0]?.markup ?? DEFAULT_CREDIT_MARKUP_BPS;
const signupMicros = Number(
  settings.rows[0]?.signup ?? DEFAULT_SIGNUP_CREDIT_MICROS,
);
await db.query(
  `insert into credit_grant (user_id, kind, amount_micros)
   values ($1, 'signup', $2)
   on conflict (user_id) where kind = 'signup' do nothing`,
  [userId, signupMicros],
);

// Deterministic per run, so a re-seed looks the same.
let state = 20_261_214;
function random() {
  state = (state * 1_103_515_245 + 12_345) % 2_147_483_648;
  return state / 2_147_483_648;
}
function between(min: number, max: number) {
  return Math.round(min + random() * (max - min));
}
function pickModel(): Model {
  let roll = random();
  for (const [model, price] of Object.entries(PRICES) as [
    Model,
    (typeof PRICES)[Model],
  ][]) {
    roll -= price.weight;
    if (roll <= 0) {
      return model;
    }
  }
  return "claude-opus-5-5";
}

const chatId = crypto.randomUUID();
const messageId = crypto.randomUUID();
const runId = `wrun_seed_${crypto.randomUUID()}`;
await db.query(
  `insert into chat (id, user_id, title, model_id, effort, archived_at)
   values ($1, $2, $3, 'claude-opus-5-5', 'medium', now())`,
  [chatId, userId, SEED_TITLE],
);
await db.query(
  `insert into message (id, chat_id, role, parts, status)
   values ($1, $2, 'assistant', '[]', 'completed')`,
  [messageId, chatId],
);
await db.query(
  `insert into run (id, chat_id, user_id, assistant_message_id, trigger,
                    requested_model_id, effort, status)
   values ($1, $2, $3, $4, 'submit', 'claude-opus-5-5', 'medium', 'completed')`,
  [runId, chatId, userId, messageId],
);

const today = new Date();
today.setUTCHours(0, 0, 0, 0);
let calls = 0;
let total = 0;
let charged = 0;
for (let back = days - 1; back >= 0; back--) {
  const weekend = [0, 6].includes(
    new Date(today.getTime() - back * 86_400_000).getUTCDay(),
  );
  // Some quiet days, busier weekdays, today partly through.
  const count =
    random() < 0.12 ? 0 : between(weekend ? 2 : 6, weekend ? 10 : 30);
  for (let index = 0; index < count; index++) {
    const model = pickModel();
    const price = PRICES[model];
    const at = new Date(
      today.getTime() -
        back * 86_400_000 +
        between(
          0,
          back === 0 ? Math.max(1, Date.now() % 86_400_000) : 86_399_000,
        ),
    );
    const turn = between(1, 12);
    const noCache = between(40, 900);
    const cacheRead = turn > 1 ? between(4_000, 60_000) * Math.min(turn, 6) : 0;
    const cacheWrite = between(300, turn > 1 ? 3_000 : 18_000);
    const reasoning = between(0, 3_000);
    const output = reasoning + between(150, 2_500);
    const input = noCache + cacheRead + cacheWrite;
    const unpriced = random() < 0.025;
    const nano = (tokens: number, usdPerMillion: number) =>
      Math.round((tokens * usdPerMillion * USD) / 1_000_000);
    const priced = [
      nano(noCache, price.input),
      nano(cacheRead, price.input * 0.1),
      nano(cacheWrite, price.input * 1.25),
      nano(output, price.output),
    ];
    const basis = priced.reduce((sum, part) => sum + part, 0);
    const parts = unpriced ? null : priced;
    const cost = unpriced ? null : basis;
    // An unpriced call is charged at an estimated price, as the app does.
    const estimated = unpriced ? basis : null;
    const credits = chargeMicros(basis, markupBps);
    total += cost ?? 0;
    charged += credits;
    calls++;
    await db.query(
      `insert into model_call (
         run_id, user_id, call_key, step_id, attempt, purpose, kept,
         requested_model_id, served_model_id, finish_reason,
         input_tokens, input_no_cache_tokens, cache_read_tokens,
         cache_write_tokens, cache_write5m_tokens, output_tokens,
         reasoning_tokens, total_tokens,
         cost_input_no_cache_nano_usd, cost_cache_read_nano_usd,
         cost_cache_write_nano_usd, cost_output_nano_usd, cost_nano_usd,
         unpriced_reason, latency_ms, started_at, finished_at, created_at,
         credit_markup_bps, estimated_cost_nano_usd, credit_micros)
       values ($1, $2, $3, $4, 1, $5, true, $6, $6, 'stop',
               $7, $8, $9, $10, $10, $11, $12, $13,
               $14, $15, $16, $17, $18, $19, $20, $21, $21, $21,
               $22, $23, $24)`,
      [
        runId,
        userId,
        `seed:${runId}:${calls}`,
        `step_${calls}`,
        index === 0 ? "title" : "chat",
        model,
        input,
        noCache,
        cacheRead,
        cacheWrite,
        output,
        reasoning,
        input + output,
        parts?.[0] ?? null,
        parts?.[1] ?? null,
        parts?.[2] ?? null,
        parts?.[3] ?? null,
        cost,
        unpriced ? "seed: unknown price" : null,
        between(800, 40_000),
        at,
        markupBps,
        estimated,
        credits,
      ],
    );
  }
}
// Run totals from its calls, as the app computes them.
await db.query(
  `update run set
     cost_nano_usd = s.cost, credit_micros = s.credits,
     unpriced_calls = s.unpriced, model_calls = s.calls
   from (
     select coalesce(sum(cost_nano_usd), 0) cost,
       coalesce(sum(credit_micros), 0) credits,
       count(*) filter (where cost_nano_usd is null) unpriced,
       count(*) calls
     from model_call where run_id = $1
   ) s
   where id = $1`,
  [runId],
);
await db.end();
console.info(
  `Seeded ${calls} model calls over ${days} days for ${email} ` +
    `($${(total / USD).toFixed(2)} priced, ` +
    `${Math.round(charged / 1_000_000).toLocaleString("en-US")} credits charged). ` +
    "Open their page under /admin/users.",
);
