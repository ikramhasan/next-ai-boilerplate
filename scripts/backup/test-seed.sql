-- Rows for scripts/test-backup-image.sh: people, chats, a credit ledger with
-- calls and tool charges of deleted accounts, files, and awkward values.
insert into "user" (name, email, email_verified)
  select 'Person ' || n, 'person' || n || '@example.com', true
  from generate_series(1, 200) n;

insert into chat (user_id, title, model_id, effort)
  select u.id, 'Chat ' || n || E' \\ "quoted" \t é বাংলা 😀', 'claude-opus-5-6', 'high'
  from "user" u, generate_series(1, 5) n;

insert into message (id, chat_id, role, parts, status, created_at)
  select gen_random_uuid(), c.id, case n % 2 when 1 then 'user' else 'assistant' end,
    jsonb_build_array(jsonb_build_object('type', 'text', 'n', 1.10, 'text',
      'plaintext-canary ' || repeat(md5(c.id::text || n), 40))),
    'completed', now() - n * interval '1.000001 minute'
  from chat c, generate_series(1, 20) n;

insert into credit_grant (user_id, kind, amount_micros)
  select id, 'signup', 500000000 from "user";

insert into model_call (user_id, call_key, step_id, attempt, requested_model_id,
    served_model_id, started_at, cost_nano_usd, credit_micros)
  select case when n % 10 = 0 then null else u.id end, u.id || ':' || n, 'step', 1,
    'claude-opus-5-6', 'claude-opus-5-6', now(), n * 1001, n * 107
  from "user" u, generate_series(1, 25) n;

insert into tool_charge (user_id, charge_key, tool_name, operation, units,
    price_per_thousand_nano_usd, cost_nano_usd, credit_markup_bps, credit_micros)
  select id, 'charge:' || id, 'searchWeb', 'search', 1, 5000000, 5000, 1000, 550
  from "user";

select graphile_worker.add_job('backup-test', json_build_object('n', n), run_at => now() + interval '10 years')
  from generate_series(1, 20) n;
