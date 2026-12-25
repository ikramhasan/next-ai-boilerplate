/*
 * What a database holds, small enough to compare: every table's row count and
 * a hash of its content, every definition (columns, constraints, indexes,
 * triggers, functions, views, types ...), the sequences, and the credit
 * ledger's totals.
 *
 * Taken from the live database inside the very snapshot `pg_dump` reads, then
 * again from the restored copy. The two must be equal however much was
 * written while the dump ran.
 */
import type pg from "pg";
import type { ServerShape } from "./postgres.mts";

export interface Fingerprint {
  tables: Record<string, { rows: string; hash: string }>;
  sequences: Record<string, { last: string; called: boolean; step: string }>;
  /** `kind name` -> definition. */
  definitions: Record<string, string>;
  /** Null in a database without the app's ledger. */
  ledger: Record<string, string> | null;
}

export interface Manifest extends Fingerprint {
  format: 1;
  id: string;
  server: ServerShape & { version: string };
  databaseBytes: number;
  /** The app's newest applied migration (milliseconds), or null. */
  migration: string | null;
  release: string | null;
  /** `alter database/role ... set`: not in a dump, so only reported. */
  settings: string[];
}

const OURS = `n.nspname !~ '^pg_' and n.nspname <> 'information_schema'`;
const notFromExtension = (catalog: string, oid: string) =>
  `not exists (select 1 from pg_depend d where d.classid = '${catalog}'::regclass and d.objid = ${oid} and d.deptype = 'e')`;

const DEFINITIONS = `
  select 'schema ' || n.nspname as name, '' as definition
    from pg_namespace n where ${OURS}
  union all
  select 'extension ' || extname, extversion from pg_extension
  union all
  select 'relation ' || n.nspname || '.' || c.relname,
      concat_ws(' ', c.relkind, c.relpersistence, c.relrowsecurity,
        c.relforcerowsecurity, c.relreplident, c.reloptions::text,
        pg_get_partkeydef(c.oid), pg_get_expr(c.relpartbound, c.oid))
    from pg_class c join pg_namespace n on n.oid = c.relnamespace
    where ${OURS} and c.relkind in ('r', 'p', 'v', 'm', 'S', 'f')
      and ${notFromExtension("pg_class", "c.oid")}
  union all
  select 'column ' || n.nspname || '.' || c.relname || '.' || a.attname,
      concat_ws(' ', row_number() over (partition by c.oid order by a.attnum),
        format_type(a.atttypid, a.atttypmod), a.attnotnull,
        'generated=' || a.attgenerated::text, 'identity=' || a.attidentity::text,
        (select k.collname from pg_collation k where k.oid = a.attcollation),
        pg_get_expr(ad.adbin, ad.adrelid))
    from pg_attribute a
    join pg_class c on c.oid = a.attrelid
    join pg_namespace n on n.oid = c.relnamespace
    left join pg_attrdef ad on ad.adrelid = a.attrelid and ad.adnum = a.attnum
    where ${OURS} and c.relkind in ('r', 'p', 'v', 'm', 'c', 'f')
      and a.attnum > 0 and not a.attisdropped
  union all
  select 'constraint ' || n.nspname || '.'
        || coalesce(c.relname, t.typname) || '.' || k.conname,
      concat_ws(' ', pg_get_constraintdef(k.oid), 'validated=' || k.convalidated)
    from pg_constraint k
    join pg_namespace n on n.oid = k.connamespace
    left join pg_class c on c.oid = k.conrelid
    left join pg_type t on t.oid = k.contypid
    where ${OURS}
  union all
  select 'index ' || n.nspname || '.' || c.relname, pg_get_indexdef(i.indexrelid)
    from pg_index i
    join pg_class c on c.oid = i.indexrelid
    join pg_namespace n on n.oid = c.relnamespace
    where ${OURS} and i.indisvalid
  union all
  select 'trigger ' || n.nspname || '.' || c.relname || '.' || t.tgname,
      concat_ws(' ', pg_get_triggerdef(t.oid), 'enabled=' || t.tgenabled::text)
    from pg_trigger t
    join pg_class c on c.oid = t.tgrelid
    join pg_namespace n on n.oid = c.relnamespace
    where ${OURS} and not t.tgisinternal
  union all
  select 'event trigger ' || evtname,
      concat_ws(' ', evtevent, evtfoid::regproc, evttags::text, evtenabled)
    from pg_event_trigger
  union all
  select 'function ' || n.nspname || '.' || p.proname || '('
        || pg_get_function_identity_arguments(p.oid) || ')',
      case when p.prokind in ('f', 'p') then pg_get_functiondef(p.oid)
        else p.prokind::text end
    from pg_proc p join pg_namespace n on n.oid = p.pronamespace
    where ${OURS} and ${notFromExtension("pg_proc", "p.oid")}
  union all
  select 'view ' || n.nspname || '.' || c.relname, pg_get_viewdef(c.oid)
    from pg_class c join pg_namespace n on n.oid = c.relnamespace
    where ${OURS} and c.relkind in ('v', 'm')
  union all
  select 'rule ' || n.nspname || '.' || c.relname || '.' || r.rulename,
      pg_get_ruledef(r.oid)
    from pg_rewrite r
    join pg_class c on c.oid = r.ev_class
    join pg_namespace n on n.oid = c.relnamespace
    where ${OURS} and r.rulename <> '_RETURN'
  union all
  select 'type ' || n.nspname || '.' || t.typname,
      concat_ws(' ', t.typtype,
        case when t.typtype = 'd' then
          concat_ws(' ', format_type(t.typbasetype, t.typtypmod), t.typnotnull, t.typdefault)
        end,
        (select string_agg(quote_literal(e.enumlabel), ',' order by e.enumsortorder)
          from pg_enum e where e.enumtypid = t.oid))
    from pg_type t join pg_namespace n on n.oid = t.typnamespace
    where ${OURS} and t.typtype in ('e', 'd', 'r', 'c')
      and ${notFromExtension("pg_type", "t.oid")}
  union all
  select 'policy ' || n.nspname || '.' || c.relname || '.' || p.polname,
      concat_ws(' ', p.polcmd, p.polpermissive, pg_get_expr(p.polqual, p.polrelid),
        pg_get_expr(p.polwithcheck, p.polrelid))
    from pg_policy p
    join pg_class c on c.oid = p.polrelid
    join pg_namespace n on n.oid = c.relnamespace
    where ${OURS}
  union all
  select 'statistics ' || n.nspname || '.' || s.stxname,
      pg_get_statisticsobjdef(s.oid)
    from pg_statistic_ext s join pg_namespace n on n.oid = s.stxnamespace
    where ${OURS}
  union all
  select 'sequence ' || n.nspname || '.' || c.relname,
      concat_ws(' ', format_type(s.seqtypid, null), s.seqstart, s.seqincrement,
        s.seqmin, s.seqmax, s.seqcache, s.seqcycle)
    from pg_sequence s
    join pg_class c on c.oid = s.seqrelid
    join pg_namespace n on n.oid = c.relnamespace
    where ${OURS}`;

/** Text forms that do not depend on the session, server or its defaults. */
const SESSION = `
  set local search_path = pg_catalog;
  set local timezone = 'UTC';
  set local datestyle = 'ISO, YMD';
  set local intervalstyle = 'postgres';
  set local bytea_output = 'hex';
  set local extra_float_digits = 1;
  set local xmlbinary = 'base64';
  set local lc_monetary = 'C';
  set local row_security = off;
  set local statement_timeout = 0;
  set local idle_in_transaction_session_timeout = 0`;

/** Call inside a transaction; `repeatable read` for the live database. */
export async function fingerprint(client: pg.Client): Promise<Fingerprint> {
  // Before `pg_dump` starts: a sequence ignores snapshots and only moves on,
  // so the dump's value can be later than ours, never earlier.
  await client.query(SESSION);
  const sequences: Fingerprint["sequences"] = {};
  const { rows: sequenceRows } = await client.query<{
    name: string;
    quoted: string;
    step: string;
  }>(`select n.nspname || '.' || c.relname as name,
        format('%I.%I', n.nspname, c.relname) as quoted,
        s.seqincrement::text as step
      from pg_sequence s join pg_class c on c.oid = s.seqrelid
      join pg_namespace n on n.oid = c.relnamespace
      where ${OURS} order by 1`);
  for (const { name, quoted, step } of sequenceRows) {
    const { rows } = await client.query<{ last: string; called: boolean }>(
      `select last_value::text as last, is_called as called from ${quoted}`,
    );
    const [row] = rows;
    if (row) {
      sequences[name] = { ...row, step };
    }
  }

  const definitions: Fingerprint["definitions"] = {};
  const { rows: definitionRows } = await client.query<{
    name: string;
    definition: string | null;
  }>(`${DEFINITIONS} order by 1`);
  for (const { name, definition } of definitionRows) {
    definitions[name] = definition ?? "";
  }

  const tables: Fingerprint["tables"] = {};
  const { rows: tableRows } = await client.query<{
    name: string;
    quoted: string;
  }>(`select n.nspname || '.' || c.relname as name,
        format('%I.%I', n.nspname, c.relname) as quoted
      from pg_class c join pg_namespace n on n.oid = c.relnamespace
      where ${OURS} and c.relkind in ('r', 'm') order by 1`);
  for (const { name, quoted } of tableRows) {
    // A sum of row hashes: the same whatever order the rows come in, and
    // unlike an exclusive or it notices a row that is there twice.
    const { rows } = await client.query<{ rows: string; hash: string }>(
      `select count(*)::text as rows,
         coalesce(sum(hashtextextended("the row"::text, 0)::numeric), 0)::text as hash
       from only ${quoted} as "the row"`,
    );
    const [row] = rows;
    if (row) {
      tables[name] = row;
    }
  }
  return {
    tables,
    sequences,
    definitions,
    ledger: await ledgerOf(client, new Set(Object.keys(definitions))),
  };
}

/** The balance rule of src/lib/credits/balance.ts, over everyone. */
async function ledgerOf(
  client: pg.Client,
  known: ReadonlySet<string>,
): Promise<Record<string, string> | null> {
  const needed = ["credit_grant", "model_call", "tool_charge", "charge"];
  if (!needed.every((name) => known.has(`relation public.${name}`))) {
    return null;
  }
  const { rows } = await client.query<Record<string, string>>(`
    with balance as (
      select user_id, sum(micros) as micros from (
        select user_id, amount_micros as micros from public.credit_grant
        union all
        select user_id, -credit_micros from public.charge
      ) as entries group by user_id
    )
    select
      (select coalesce(sum(amount_micros), 0)::text from public.credit_grant) as "credits granted",
      (select coalesce(sum(credit_micros), 0)::text from public.charge) as "credits charged",
      (select coalesce(sum(credit_micros), 0)::text from (
        select credit_micros from public.model_call
        union all select credit_micros from public.tool_charge) as calls) as "credits of calls and tools",
      (select coalesce(sum(cost_nano_usd), 0)::text from public.charge) as "provider cost",
      (select count(*)::text from balance) as "accounts with a balance",
      (select coalesce(sum(micros), 0)::text from balance) as "sum of balances",
      (select coalesce(sum(hashtextextended(
        coalesce(user_id::text, 'none') || ':' || micros, 0)::numeric), 0)::text
        from balance) as "each account's balance"`);
  return rows[0] ?? null;
}

function compareMaps<T>(
  what: string,
  expected: Record<string, T>,
  actual: Record<string, T>,
  differs: (expected: T, actual: T) => string | null,
): string[] {
  const problems: string[] = [];
  for (const [name, value] of Object.entries(expected)) {
    const other = actual[name];
    if (other === undefined) {
      problems.push(`${what}${name} is missing`);
    } else {
      const difference = differs(value, other);
      if (difference) {
        problems.push(`${what}${name} ${difference}`);
      }
    }
  }
  for (const name of Object.keys(actual)) {
    if (expected[name] === undefined) {
      problems.push(`${what}${name} was not in the original`);
    }
  }
  return problems;
}

const VARCHAR_LIST =
  /\(ARRAY\[('(?:[^']|'')*'::character varying(?:, '(?:[^']|'')*'::character varying)*)\]\)::text\[\]/g;

/**
 * Postgres words one thing differently after a round trip: a list of
 * `varchar` constants compared as `text`, `(ARRAY['a'::character
 * varying])::text[]`, comes back with the cast on each element. Exactly that
 * is put into its later form; any other change of a definition counts.
 */
function settled(definition: string): string {
  return definition.replace(
    VARCHAR_LIST,
    (_, list: string) =>
      `ARRAY[${list.replace(/'(?:[^']|'')*'::character varying/g, "($&)::text")}]`,
  );
}

/** Every way the restored copy differs from the original. No row content. */
export function differences(
  expected: Fingerprint,
  actual: Fingerprint,
): string[] {
  return [
    ...compareMaps("table ", expected.tables, actual.tables, (a, b) => {
      if (a.rows !== b.rows) {
        return `has ${b.rows} rows instead of ${a.rows}`;
      }
      return a.hash === b.hash ? null : "has other content";
    }),
    ...compareMaps("", expected.definitions, actual.definitions, (a, b) =>
      settled(a) === settled(b) ? null : "is defined differently",
    ),
    ...compareMaps(
      "sequence ",
      expected.sequences,
      actual.sequences,
      (a, b) => {
        const ahead = BigInt(b.last) - BigInt(a.last);
        const behind = a.step.startsWith("-") ? ahead > 0n : ahead < 0n;
        return behind || (ahead === 0n && a.called && !b.called)
          ? `is at ${b.last}, behind ${a.last}`
          : null;
      },
    ),
    ...(expected.ledger || actual.ledger
      ? compareMaps(
          "credit ledger: ",
          expected.ledger ?? {},
          actual.ledger ?? {},
          (a, b) => (a === b ? null : `differs (${b} instead of ${a})`),
        )
      : []),
  ];
}
