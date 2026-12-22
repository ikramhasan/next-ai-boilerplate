/*
 * Seed the admin area with plausible data: users with varied sign-up
 * dates, activity, spend (charged in credits with the markup in force),
 * sign-up credits and a few admin credit adjustments, bans and custom
 * caps, plus one admin account
 * with two-step verification whose password and TOTP secret it prints.
 * Development databases only: it refuses NODE_ENV=production and any
 * database that is not on this machine.
 *
 *   pnpm admin:seed                     300 users (the UI's sample data)
 *   pnpm admin:seed --users 100000      a load test (millions of model calls)
 *   pnpm admin:seed --remove            delete everything it seeded
 *
 * Seeded accounts use the `@seed.example.com` domain; running it again
 * replaces them (deleting the users cascades to everything they own). Only
 * the admin can sign in (the others have no password). Runs on plain Node
 * (type stripping).
 */
import { existsSync } from "node:fs";
import { hashPassword, symmetricEncrypt } from "better-auth/crypto";
import { database } from "../e2e/chat-helpers.mts";
import {
  chargeMicros,
  DEFAULT_CREDIT_MARKUP_BPS,
  DEFAULT_SIGNUP_CREDIT_MICROS,
} from "./credit-math.mts";

const DOMAIN = "seed.example.com";
const ADMIN_EMAIL = `admin@${DOMAIN}`;

const args = process.argv.slice(2);
const remove = args.includes("--remove");
const usersIndex = args.indexOf("--users");
const userCount = usersIndex >= 0 ? Number(args[usersIndex + 1]) : 300;
if (!Number.isInteger(userCount) || userCount < 1 || userCount > 500_000) {
  console.error("--users must be a whole number from 1 to 500000");
  process.exit(1);
}

if (existsSync(".env.local")) {
  process.loadEnvFile(".env.local");
}
const { env } = await import("../src/env.ts");
if (env.NODE_ENV === "production") {
  console.error("Refusing to seed with NODE_ENV=production.");
  process.exit(1);
}
// The host we connect to, not the server's own address: Postgres in a
// container reports its bridge address (172.x), which says nothing about
// where it runs. Loopback only; any other host (a LAN or Docker address
// included) could be someone else's database.
const LOOPBACK_HOSTS = new Set(["localhost", "127.0.0.1", "::1", "[::1]"]);
const databaseHost = new URL(env.DATABASE_URL).hostname;
if (!LOOPBACK_HOSTS.has(databaseHost)) {
  console.error(
    `Refusing to seed a database that is not on this machine (${databaseHost || "no host"}).`,
  );
  process.exit(1);
}
// Checked before connecting: nothing is sent to any other host.
const db = await database();

const pattern = `%@${DOMAIN}`;
// Audit rows outlive their users (set null); remove the seeded ones too.
await db.query("delete from admin_event where target_email like $1", [pattern]);
// So are model calls and tool charges (user_id set null); remove the
// seeded ones first.
for (const table of ["model_call", "tool_charge"]) {
  await db.query(
    `delete from ${table} where user_id in (select id from "user" where email like $1)`,
    [pattern],
  );
}
// Deleting an account archives its revenue history (a trigger on "user",
// the admin revenue figures); seeded accounts are not history, so the rows
// this deletion archived (stamped with its transaction's time) go too.
await db.query("begin");
await db.query('delete from "user" where email like $1', [pattern]);
await db.query("delete from revenue_archive_account where deleted_at = now()");
await db.query("commit");
if (remove) {
  console.info(`Removed every @${DOMAIN} account and what it owned.`);
  await db.end();
  process.exit(0);
}

const started = Date.now();
console.info(`Seeding ${userCount} users…`);

// Credits as the app would charge and grant them now.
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

// Users: sign-ups spread over 180 days, more of them recently.
await db.query(
  `insert into "user" (name, email, email_verified, two_factor_enabled, created_at, updated_at)
   select
     (array['Ada','Grace','Alan','Edsger','Barbara','Ken','Margaret','Linus','Radia','Donald','Frances','Tim'])[1 + (g % 12)]
       || ' ' || (array['Lovelace','Hopper','Turing','Dijkstra','Liskov','Thompson','Hamilton','Torvalds','Perlman','Knuth','Allen','Berners-Lee'])[1 + ((g / 12) % 12)]
       || case when g % 7 = 0 then ' ' || g else '' end,
     'user' || g || '@${DOMAIN}',
     random() < 0.88,
     random() < 0.22,
     now() - power(random(), 1.6) * 180 * interval '1 day',
     now()
   from generate_series(1, $1::int) g`,
  [userCount],
);

// Bans: some permanent, some running out, some already expired.
await db.query(
  `insert into user_ban (user_id, reason, created_at, expires_at)
   select id,
     (array['Spam','Abuse of the free tier','Chargeback','Automated traffic'])[1 + floor(random() * 4)::int],
     now() - random() * 20 * interval '1 day',
     case floor(random() * 3)::int
       when 0 then null
       when 1 then now() + (1 + random() * 30) * interval '1 day'
       else now() - random() * 5 * interval '1 day'
     end
   from "user" where email like $1 and random() < 0.04`,
  [pattern],
);

// Custom daily caps: a few raised, a few lowered, a few blocked.
await db.query(
  `insert into user_limit (user_id, daily_spend_cap_nano_usd)
   select id, (array[0, 1000000000, 2000000000, 50000000000])[1 + floor(random() * 4)::int]
   from "user" where email like $1 and random() < 0.03`,
  [pattern],
);

// Everyone got their sign-up credits when they joined.
await db.query(
  `insert into credit_grant (user_id, kind, amount_micros, created_at)
   select id, 'signup', $2, created_at from "user" where email like $1`,
  [pattern, signupMicros],
);

// Activity: 70% of users have one chat with up to ~30 turns since joining,
// each turn one or two billed model calls (a few unpriced, charged at an
// estimated price as the app does).
await db.query(
  `insert into chat (id, user_id, title, model_id, effort, created_at, last_message_at)
   select gen_random_uuid(), id, 'Seeded', 'claude-opus-5-6', 'medium', created_at, created_at
   from "user" where email like $1 and random() < 0.7`,
  [pattern],
);
await db.query(
  `insert into message (id, chat_id, role, parts, status, created_at)
   select gen_random_uuid(), c.id, 'assistant', '[]', 'completed', c.created_at
   from chat c join "user" u on u.id = c.user_id where u.email like $1`,
  [pattern],
);
await db.query(
  `insert into run (id, chat_id, user_id, assistant_message_id, trigger,
     requested_model_id, effort, status, started_at, finished_at, duration_ms,
     time_to_first_token_ms, model_calls, tool_calls, error)
   select 'wrun_seed_' || gen_random_uuid(), c.id, c.user_id, m.id, 'submit',
     (array['claude-opus-5-6','claude-sonnet-5-6','claude-haiku-5-5'])[1 + floor(random() * 3)::int],
     'medium', r.status,
     r.at, r.at + r.ms * interval '1 millisecond', r.ms, 300 + floor(random() * 2000)::int,
     1 + floor(random() * 2)::int, floor(random() * 2)::int,
     case when r.status = 'failed'
       then jsonb_build_object('kind', 'overloaded', 'message', 'Claude is overloaded at the moment. Try again shortly.')
     end
   from chat c
   join "user" u on u.id = c.user_id
   join message m on m.chat_id = c.id
   cross join lateral (
     select
       c.created_at + power(random(), 0.6) * (now() - c.created_at) as at,
       (2000 + floor(random() * 40000))::int as ms,
       case when random() < 0.06 then 'failed' when random() < 0.05 then 'stopped' else 'completed' end as status
     from generate_series(1, 1 + floor(random() * 30)::int)
   ) r
   where u.email like $1`,
  [pattern],
);
await db.query(
  `insert into model_call (run_id, user_id, call_key, step_id, attempt, purpose,
     status, kept, requested_model_id, served_model_id, input_tokens,
     input_no_cache_tokens, cache_read_tokens, cache_write_tokens, output_tokens,
     reasoning_tokens, total_tokens, cost_nano_usd, estimated_cost_nano_usd,
     credit_markup_bps, credit_micros, started_at, finished_at, created_at)
   select r.id, r.user_id, r.id || ':step_' || s || ':1', 'step_' || s, 1,
     case when s = 2 then 'title' else 'chat' end,
     'completed', true, r.requested_model_id, r.requested_model_id,
     t.input, t.input / 4, t.input / 2, t.input - t.input / 4 - t.input / 2,
     t.output, t.output / 3, t.input + t.output,
     case when t.unpriced then null else t.basis end,
     case when t.unpriced then t.basis end,
     $2::int,
     -- chargeMicros in SQL: ceil(basis * (10000 + bps) / 10000 / 10),
     -- checked against the real function below.
     (t.basis * (10000 + $2::int) + 99999) / 100000,
     r.started_at, r.finished_at, r.started_at + s * interval '1 second'
   from run r
   cross join lateral generate_series(1, r.model_calls) s
   cross join lateral (
     select i as input, o as output,
       (i * 3 + o * 15)::bigint * 1000 as basis,
       random() < 0.02 as unpriced
     -- Refers to s so it is drawn again for every call.
     from (select (800 + floor(random() * 30000))::int as i,
                  (100 + floor(random() * 3000))::int as o
           where s is not null) x
   ) t
   where r.user_id in (select id from "user" where email like $1)`,
  [pattern, markupBps],
);
// The SQL above must charge exactly what the app charges.
const sample = await db.query<{
  basis: string;
  bps: number;
  credits: string;
}>(
  `select coalesce(cost_nano_usd, estimated_cost_nano_usd) basis,
     credit_markup_bps bps, credit_micros credits
   from model_call m join "user" u on u.id = m.user_id
   where u.email like $1 limit 1000`,
  [pattern],
);
for (const row of sample.rows) {
  if (chargeMicros(Number(row.basis), row.bps) !== Number(row.credits)) {
    throw new Error(
      `Seeded credits disagree with chargeMicros: ${JSON.stringify(row)}`,
    );
  }
}
// Run totals from their calls, as the app computes them.
await db.query(
  `update run r set
     input_tokens = s.input, output_tokens = s.output, total_tokens = s.total,
     cost_nano_usd = s.cost, unpriced_calls = s.unpriced,
     credit_micros = s.credits
   from (
     select run_id, sum(input_tokens) input, sum(output_tokens) output,
       sum(total_tokens) total, coalesce(sum(cost_nano_usd), 0) cost,
       count(*) filter (where cost_nano_usd is null) unpriced,
       coalesce(sum(credit_micros), 0) credits
     from model_call where user_id in (select id from "user" where email like $1)
     group by run_id
   ) s
   where r.id = s.run_id`,
  [pattern],
);
await db.query(
  `update chat c set last_message_at = s.last
   from (select chat_id, max(started_at) last from run group by chat_id) s
   where c.id = s.chat_id and c.user_id in (select id from "user" where email like $1)`,
  [pattern],
);
// Sign-ins for the "last sign-in" column.
await db.query(
  `insert into auth_event (type, user_id, ip_address, user_agent, detail, created_at)
   select 'sign_in', id, '203.0.113.' || (1 + floor(random() * 250)::int),
     'Mozilla/5.0 (seeded)', '{"method":"password"}'::jsonb,
     created_at + power(random(), 0.5) * (now() - created_at)
   from "user" where email like $1 and email_verified`,
  [pattern],
);

// The admin: a password, a verified email, two-step verification on.
const password = `Seed admin ${crypto.randomUUID()}`;
const alphabet = "ABCDEFGHIJKLMNOPQRSTUVWXYZ234567";
const totpSecret = Array.from(
  crypto.getRandomValues(new Uint8Array(32)),
  (byte) => alphabet[byte % 32],
).join("");
const backupCodes = Array.from({ length: 10 }, () => {
  const code = crypto.randomUUID().replaceAll("-", "").slice(0, 10);
  return `${code.slice(0, 5)}-${code.slice(5)}`;
});
const adminRow = await db.query<{ id: string }>(
  `insert into "user" (name, email, email_verified, two_factor_enabled)
   values ('Seed Admin', $1, true, true) returning id`,
  [ADMIN_EMAIL],
);
const adminId = adminRow.rows[0]?.id;
if (!adminId) {
  throw new Error("Could not create the admin.");
}
await db.query(
  `insert into account (account_id, provider_id, user_id, password)
   values ($1, 'credential', $2, $3)`,
  [adminId, adminId, await hashPassword(password)],
);
await db.query(
  `insert into two_factor (secret, backup_codes, user_id, verified)
   values ($1, $2, $3, true)`,
  [
    // Better Auth reads `base32:<secret>` as an imported authenticator key.
    await symmetricEncrypt({
      key: env.BETTER_AUTH_SECRET,
      data: `base32:${totpSecret}`,
    }),
    await symmetricEncrypt({
      key: env.BETTER_AUTH_SECRET,
      data: JSON.stringify(backupCodes),
    }),
    adminId,
  ],
);
// The grant, as `pnpm admin:grant` writes it.
await db.query("insert into admin (user_id, granted_by) values ($1, $2)", [
  adminId,
  "cli:seed",
]);
await db.query(
  `insert into admin_event (actor_label, action, target_user_id, target_email, details)
   values ('cli', 'admin.grant', $1, $2, '{"grantedBy":"cli:seed"}')`,
  [adminId, ADMIN_EMAIL],
);
// A little audit history about seeded users.
await db.query(
  `insert into admin_event (actor_user_id, actor_label, action, target_user_id, target_email, details, created_at)
   select $1, $2, 'user.ban', b.user_id, u.email,
     jsonb_build_object('reason', b.reason, 'expiresAt', b.expires_at, 'sessionsRevoked', 0), b.created_at
   from user_ban b join "user" u on u.id = b.user_id where u.email like $3`,
  [adminId, ADMIN_EMAIL, pattern],
);
// Credit adjustments by the admin (some removals), each with its audit row,
// as `adjustUserCredits` writes them.
await db.query(
  `with picked as (
     select u.id, u.email,
       (array[250, 1000, 5000, -100, -2000])[1 + floor(random() * 5)::int]::bigint * 1000000 as amount,
       (array['Refund for the outage on Dec 12', 'Beta cohort welcome credits',
              'Enterprise pilot', 'Clawback: granted twice by mistake',
              'Goodwill after a support ticket'])[1 + floor(random() * 5)::int] as note,
       greatest(u.created_at + interval '1 minute',
         now() - random() * 30 * interval '1 day') as at
     from "user" u where u.email like $3 and u.id <> $1 and random() < 0.04
   ), granted as (
     insert into credit_grant (user_id, kind, amount_micros, note, created_by, created_at)
     select id, 'admin', amount, note, $1, at from picked
     returning id, user_id, amount_micros, note, created_at
   )
   insert into admin_event (actor_user_id, actor_label, action, target_user_id, target_email, details, created_at)
   select $1, $2, 'user.credit_adjust', g.user_id, p.email,
     jsonb_build_object('grantId', g.id, 'amountMicros', g.amount_micros, 'reason', g.note,
       -- The CTE's own row is not visible to this statement: add it.
       'remainingMicros',
         (select coalesce(sum(amount_micros), 0) from credit_grant where user_id = g.user_id and created_at <= g.created_at)
         + g.amount_micros
         - (select coalesce(sum(credit_micros), 0) from model_call where user_id = g.user_id and created_at <= g.created_at)),
     g.created_at
   from granted g join picked p on p.id = g.user_id`,
  [adminId, ADMIN_EMAIL, pattern],
);

await db.query("analyze");
const counts = await db.query<{ users: string; runs: string; calls: string }>(
  `select
     (select count(*) from "user" where email like $1) users,
     (select count(*) from run r join "user" u on u.id = r.user_id where u.email like $1) runs,
     (select count(*) from model_call m join "user" u on u.id = m.user_id where u.email like $1) calls`,
  [pattern],
);
await db.end();

const row = counts.rows[0];
console.info(
  `Seeded ${row?.users} users, ${row?.runs} turns, ${row?.calls} model calls in ${((Date.now() - started) / 1000).toFixed(1)} s.`,
);
console.info(`
Sign in as the seeded admin (development only):
  email          ${ADMIN_EMAIL}
  password       ${password}
  TOTP secret    ${totpSecret}
  backup codes   ${backupCodes.join(" ")}
Add the TOTP secret to an authenticator app (or compute a code from it),
then sign in at /sign-in, add a passkey in Settings > Security (a password
manager, the device's own, or Chrome DevTools' WebAuthn panel), and open
/admin.`);
