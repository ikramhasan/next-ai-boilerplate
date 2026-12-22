import "server-only";
import { type SQL, sql } from "drizzle-orm";
import { db } from "@/db/client";
import { type AdminContext, assertAdmin } from "@/lib/auth/session";
import { billingSource } from "@/lib/billing/config";
import {
  BILLING_INTERVALS,
  type BillingInterval,
  monthlyRecurringCents,
  PLAN_IDS,
  type PlanId,
} from "@/lib/billing/plans";
import { LIVE_STATUSES, PAID_STATUSES } from "@/lib/billing/types";
import type { RevenueRange } from "./filters";
import {
  dayKey,
  type RevenueBucket,
  revenueWindow,
  utcMonthStart,
  windowDays,
} from "./revenue-math";
import { DAY_MS } from "./windows";

/*
 * Revenue (AGENTS.md "Admin", docs/architecture.md "Revenue"): recurring
 * revenue, subscribers, how they move, convert and stay, and what the AI
 * costs against what they pay. Account counts and money only; nothing of
 * any conversation.
 *
 * Who paid when comes from the ledger the app already keeps: one
 * `billing_allowance` row per paid month of a subscription (granted only
 * for a paid period, closed early by a cancellation, a refund or a
 * restarted period). A month is worth its `mrr_cents` (the plan's list
 * price for a month, frozen when it was granted), so MRR at any instant
 * is the sum of the months in force then, and history needs no snapshots.
 * List prices are before tax and there are no discounts, so they are what
 * the business earns; the provider's dashboard has the cash.
 *
 * A range (`revenueWindow`) decides what the figures cover: MRR and
 * subscribers at its end against its start, flows (movements, packs,
 * revenue, AI cost) over it, cohorts that began in it. What is at risk is
 * about now, so only a range that reaches today has it.
 *
 * Every figure reads this deployment's billing source only (live store,
 * test store or mock). All days are UTC.
 */

/** A plan's list price for a month, in SQL, for months stored without one. */
function listPrice(plan: SQL, interval: SQL): SQL {
  const cases = sql.join(
    PLAN_IDS.flatMap((id) =>
      BILLING_INTERVALS.map(
        (term) =>
          sql`when ${plan} = ${id} and ${interval} = ${term} then ${monthlyRecurringCents({ plan: id, interval: term })}::int`,
      ),
    ),
    sql` `,
  );
  return sql`case ${cases} else 0 end`;
}

/**
 * Who paid what when: `[start, finish)` at `mrr` cents a month on `plan`.
 * One span per paid month, two for a month upgraded in its course (the
 * earlier price until the upgrade). `month_start` and `period_end` are
 * the month's own, for prorating.
 *
 * The months of deleted accounts come from their anonymous archive
 * (`revenue_archive_month`), under a random id of their own, so deleting
 * an account does not rewrite history.
 */
function paidMonths(source: string): SQL {
  // Not materialized: the planner reaches the tables' indexes through it.
  // An open month counts until it is closed (a renewal closes it and opens
  // the next in one transaction, so months follow each other without a
  // gap); a closed one until its end, or until it was closed if earlier.
  // A failed renewal (`past_due`) keeps the last month counting while the
  // provider retries: the subscriber is lost only when it gives up.
  return sql`months as not materialized (
    select a.user_id, a.plan, coalesce(a.interval, s.interval) as interval,
      a.period_start, a.period_end,
      case
        when a.settled_at is null then 'infinity'::timestamptz
        when s.status = 'past_due' and a.cycle_start = s.current_period_start
          and a.period_end = s.current_period_end then 'infinity'::timestamptz
        else least(a.period_end, a.settled_at) end as finish,
      a.mrr_cents, a.upgraded_at, a.upgraded_from_plan,
      a.upgraded_from_mrr_cents
    from billing_allowance a
    join billing_subscription s on s.id = a.subscription_id
    where s.source = ${source}
    union all
    select account_id, plan, interval, period_start, period_end, finish,
      mrr_cents, upgraded_at, upgraded_from_plan, upgraded_from_mrr_cents
    from revenue_archive_month where source = ${source}
  ),
  paid as not materialized (
    select m.user_id, seg.plan, m.interval, seg.start, m.period_start as month_start,
      m.period_end, seg.finish, seg.mrr
    from months m cross join lateral (values
      (m.upgraded_from_plan, m.period_start, least(m.finish, m.upgraded_at),
        coalesce(m.upgraded_from_mrr_cents,
          ${listPrice(sql`m.upgraded_from_plan`, sql`m.interval`)})::bigint),
      (m.plan, coalesce(m.upgraded_at, m.period_start), m.finish,
        coalesce(m.mrr_cents, ${listPrice(sql`m.plan`, sql`m.interval`)})::bigint)
    ) seg(plan, start, finish, mrr)
    where seg.plan is not null and seg.start < seg.finish
  )`;
}

/**
 * Revenue in cents over a range from the accounts `whose` picks (a
 * condition on `user_id`), counted as the page counts it: only the time
 * served of each paid month, at the price in force.
 */
export async function paidCentsOf(
  whose: SQL,
  from: Date,
  to: Date,
): Promise<number> {
  const result = await db.execute<{ cents: string }>(sql`
    with ${paidMonths(billingSource())}
    select ${servedCents(from, to)} as cents
    from paid where start < ${to} and finish > ${from} and ${whose}`);
  return Math.round(Number(result.rows[0]?.cents ?? 0));
}

/** The served share of each span of `paid` within a range, summed. */
function servedCents(from: Date, to: Date): SQL {
  return sql`coalesce(sum(
    mrr * extract(epoch from least(finish, period_end, ${to}) - greatest(start, ${from}))
      / extract(epoch from period_end - month_start)
  ), 0)`;
}

/** How many months after the first payment the retention cohorts follow. */
const COHORT_OFFSETS = 12;

export interface RevenuePeriod {
  /** The period's first UTC day, `YYYY-MM-DD` (a day, week or month). */
  start: string;
  /** MRR and subscribers when the period began. */
  startMrrCents: number;
  startSubscribers: number;
  /** When it ended; for the last period, the range's end. */
  mrrCents: number;
  subscribers: number;
  /** MRR movements over the period (all positive amounts). */
  newCents: number;
  expansionCents: number;
  reactivationCents: number;
  contractionCents: number;
  churnCents: number;
  newSubscribers: number;
  reactivatedSubscribers: number;
  churnedSubscribers: number;
}

export interface ConversionCohort {
  /** Sign-up month, `YYYY-MM` (UTC). */
  month: string;
  signups: number;
  /** Sign-ups whose first 30 days are over. */
  matured: number;
  /** Of those, how many paid within their first 30 days. */
  paidWithin30d: number;
  /** Paid at any time so far. */
  paid: number;
}

export interface RetentionCell {
  /** Months after the first payment (0: the first month). */
  offset: number;
  /** Still paying then (`offset` months after each one's first payment). */
  subscribers: number;
  mrrCents: number;
}

export interface RetentionCohort {
  /** First paid month, `YYYY-MM` (UTC). */
  month: string;
  size: number;
  /** Their MRR in their first month. */
  startMrrCents: number;
  /** Offsets every member has reached by now, from 0. */
  cells: RetentionCell[];
}

export interface PlanMix {
  plan: PlanId;
  interval: BillingInterval;
  /** Paying at the range's end. */
  subscribers: number;
  mrrCents: number;
  /** AI cost of the people on this plan over the range. */
  costNanoUsd: number;
  /** People on this plan at any time in the range. */
  subscribersInRange: number;
}

export interface AdminRevenue {
  /** The range as resolved: inclusive UTC days and the chart's buckets. */
  window: {
    firstDay: string;
    lastDay: string;
    days: number;
    bucket: RevenueBucket;
    current: boolean;
  };
  /** At the range's end, and at its start. */
  mrrCents: number;
  subscribers: number;
  start: { mrrCents: number; subscribers: number };
  /** One per bucket of the range, oldest first. */
  periods: RevenuePeriod[];
  /**
   * Of the MRR paying when the range began (or at the first period start
   * with any), how much is still paid at its end: with expansion (net) and
   * without (gross). Null when nobody paid before its end.
   */
  retention: { since: string; net: number; gross: number } | null;
  /** Free → paid within 30 days, of the sign-ups whose 30 days ended in the range. */
  conversion: { signups: number; paid: number };
  /** By sign-up month, from the range's first month. */
  conversionCohorts: ConversionCohort[];
  /** By first paid month, from the range's first month. */
  retentionCohorts: RetentionCohort[];
  /** Plans and intervals with anyone on them in the range. */
  plans: PlanMix[];
  totals: {
    /** Subscription revenue earned in the range (by the day) plus packs. */
    revenueCents: number;
    /** Credit packs sold, less refunds. */
    packCents: number;
    packOrders: number;
    /** Every provider cost in the range (the `charge` view). */
    costNanoUsd: number;
    /** Of it, by people on no paid plan when they used it (deleted included). */
    freeCostNanoUsd: number;
  };
  /** Live subscriptions likely to pay less soon; null for a past range. */
  atRisk: {
    /** Cancelled, running until the period ends. */
    canceling: { subscribers: number; mrrCents: number };
    /** The provider is retrying the card (still counted in MRR). */
    paymentFailing: { subscribers: number; mrrCents: number };
    /** A lower plan or a shorter term, waiting for the renewal. */
    pendingChanges: { subscribers: number; mrrChangeCents: number };
  } | null;
}

type Row = Record<string, string | number | null>;

const num = (value: string | number | null | undefined) => Number(value ?? 0);

function pointValues(points: readonly Date[]) {
  return sql.join(
    points.map((at, k) => sql`(${k}::int, ${at}::timestamptz)`),
    sql`, `,
  );
}

async function mrrAt(source: string, at: Date) {
  const result = await db.execute<Row>(sql`
    with ${paidMonths(source)}
    select coalesce(sum(mrr), 0) as mrr, count(distinct user_id) as subscribers
    from paid where start <= ${at} and finish > ${at}`);
  const row = result.rows[0];
  return { mrrCents: num(row?.mrr), subscribers: num(row?.subscribers) };
}

/**
 * MRR at each point, per subscriber, and how each one's changed from one
 * point to the next. The state just before each point, so a change made
 * exactly at a period's start (a month granted at midnight) belongs to
 * that period: new (first payment ever), back (paid before), more,
 * less, or gone. Only people who paid at some time in the range take part
 * (the others are zero at every point); their first payment is their
 * first ever.
 */
async function movements(source: string, points: readonly Date[]) {
  const first = points[0];
  const last = points.at(-1);
  const result = await db.execute<Row>(sql`
    with ${paidMonths(source)},
    points (k, at) as (values ${pointValues(points)}),
    payers as (
      select user_id, min(start) as first_paid from paid group by user_id
      having max(finish) >= ${first} and min(start) <= ${last}
    ),
    grid as (
      select p.k, p.at, u.user_id, u.first_paid,
        coalesce(sum(m.mrr), 0)::bigint as mrr
      from points p cross join payers u
      left join paid m on m.user_id = u.user_id and m.start < p.at
        and m.finish >= p.at
      group by p.k, p.at, u.user_id, u.first_paid
    ),
    moves as (
      select k, user_id, first_paid, mrr,
        lag(mrr) over w as prev, lag(at) over w as prev_at
      from grid window w as (partition by user_id order by k)
    )
    select k,
      coalesce(sum(mrr), 0) as mrr,
      count(*) filter (where mrr > 0) as subscribers,
      coalesce(sum(mrr) filter (where prev = 0 and mrr > 0 and first_paid >= prev_at), 0) as new_mrr,
      count(*) filter (where prev = 0 and mrr > 0 and first_paid >= prev_at) as new_count,
      coalesce(sum(mrr) filter (where prev = 0 and mrr > 0 and first_paid < prev_at), 0) as back_mrr,
      count(*) filter (where prev = 0 and mrr > 0 and first_paid < prev_at) as back_count,
      coalesce(sum(mrr - prev) filter (where prev > 0 and mrr > prev), 0) as more_mrr,
      coalesce(sum(prev - mrr) filter (where prev > 0 and mrr > 0 and mrr < prev), 0) as less_mrr,
      coalesce(sum(prev) filter (where prev > 0 and mrr = 0), 0) as gone_mrr,
      count(*) filter (where prev > 0 and mrr = 0) as gone_count
    from moves group by k order by k`);
  const byPoint = new Map(result.rows.map((row) => [num(row.k), row]));
  return points.map((_, k): Row => byPoint.get(k) ?? {});
}

/**
 * Of the subscribers paying at `since`, what they pay at `until`: net
 * (with upgrades) and gross (each counted at most at what they paid then).
 */
async function windowRetention(source: string, since: Date, until: Date) {
  const result = await db.execute<Row>(sql`
    with ${paidMonths(source)},
    points (k, at) as (values (0, ${since}::timestamptz), (1, ${until}::timestamptz)),
    grid as (
      select p.k, m.user_id, sum(m.mrr)::bigint as mrr
      from points p join paid m on m.start < p.at and m.finish >= p.at
      group by p.k, m.user_id
    )
    select sum(g.mrr) as start_mrr,
      coalesce(sum(e.mrr), 0) as end_mrr,
      -- Gone by the end: nothing kept (least() would skip the null).
      coalesce(sum(least(coalesce(e.mrr, 0), g.mrr)), 0) as kept_mrr
    from grid g left join grid e on e.user_id = g.user_id and e.k = 1
    where g.k = 0`);
  const row = result.rows[0];
  const start = num(row?.start_mrr);
  if (!row || start <= 0) {
    return null;
  }
  return {
    net: num(row.end_mrr) / start,
    gross: num(row.kept_mrr) / start,
  };
}

/** Credit pack sales less refunds in `[from, to)`. */
async function packSales(source: string, from: Date, to: Date) {
  // A refund takes back the paid share of the price, like the credits.
  const result = await db.execute<Row>(sql`
    with sales as (
      select paid_at as at,
        coalesce(price_cents, credit_micros / 1000000)::bigint as cents,
        1 as orders
      from credit_pack_order
      where source = ${source} and status = 'paid'
        and paid_at >= ${from} and paid_at < ${to}
      union all
      select g.created_at,
        -round(-g.amount_micros::numeric
          * coalesce(o.price_cents, o.credit_micros / 1000000)
          / o.credit_micros)::bigint,
        0
      from credit_grant g
      join credit_pack_order o on o.id = g.pack_order_id
      where g.kind = 'credit_pack_refund' and o.source = ${source}
        and g.created_at >= ${from} and g.created_at < ${to}
      union all
      -- Deleted accounts' sales and refunds, worked out the same way.
      select at, cents, orders from revenue_archive_pack
      where source = ${source} and at >= ${from} and at < ${to}
    )
    select coalesce(sum(cents), 0) as cents, coalesce(sum(orders), 0) as orders
    from sales`);
  const row = result.rows[0];
  return { cents: num(row?.cents), orders: num(row?.orders) };
}

async function retentionCohorts(
  source: string,
  from: Date,
  to: Date,
  now: Date,
): Promise<RetentionCohort[]> {
  const result = await db.execute<Row>(sql`
    with ${paidMonths(source)},
    firsts as (
      select distinct on (user_id) user_id, start as first_paid,
        mrr as first_mrr
      from paid order by user_id, start
    ),
    cells as (
      select f.user_id, f.first_paid, f.first_mrr, k.k,
        -- A day past each anniversary: a renewal at the anniversary
        -- counts, a cancellation at it does not.
        f.first_paid + make_interval(months => k.k)
          + case when k.k = 0 then interval '0' else interval '1 day' end
          as at
      from firsts f cross join generate_series(0, ${COHORT_OFFSETS - 1}) k(k)
      where f.first_paid >= ${from} and f.first_paid < ${to}
    ),
    valued as (
      select c.*, coalesce((
        select sum(m.mrr) from paid m
        where m.user_id = c.user_id and m.start <= c.at and m.finish > c.at
      ), 0) as mrr
      from cells c
    )
    select to_char(date_trunc('month', first_paid at time zone 'UTC'), 'YYYY-MM') as month,
      k, count(*) as size,
      count(*) filter (where at <= ${now}) as reached,
      count(*) filter (where at <= ${now} and mrr > 0) as paying,
      coalesce(sum(first_mrr), 0) as start_mrr,
      coalesce(sum(mrr) filter (where at <= ${now}), 0) as mrr
    from valued group by 1, 2 order by 1, 2`);
  const cohorts = new Map<string, RetentionCohort>();
  for (const row of result.rows) {
    const month = String(row.month);
    const size = num(row.size);
    let cohort = cohorts.get(month);
    if (!cohort) {
      cohort = { month, size, startMrrCents: num(row.start_mrr), cells: [] };
      cohorts.set(month, cohort);
    }
    // Only offsets the whole cohort has reached: a partial one would
    // read as people leaving.
    if (num(row.reached) === size && cohort.cells.length === num(row.k)) {
      cohort.cells.push({
        offset: num(row.k),
        subscribers: num(row.paying),
        mrrCents: num(row.mrr),
      });
    }
  }
  return [...cohorts.values()];
}

/**
 * Free → paid within 30 days. By sign-up month for the people who signed
 * up in `[cohortFrom, to)`, and overall for those whose first 30 days
 * ended in `[from, to)`: every range has a figure, all of it final.
 * Deleted accounts count from their archive; admins are not sign-ups.
 */
async function conversion(
  source: string,
  cohortFrom: Date,
  from: Date,
  to: Date,
  now: Date,
) {
  const overallFrom = new Date(from.getTime() - 30 * DAY_MS);
  const overallTo = new Date(to.getTime() - 30 * DAY_MS);
  const lowest = overallFrom < cohortFrom ? overallFrom : cohortFrom;
  const result = await db.execute<Row>(sql`
    with ${paidMonths(source)},
    firsts as (select user_id, min(start) as first_paid from paid group by user_id),
    signups as (
      select u.id as user_id, u.created_at from "user" u
      where u.created_at >= ${lowest} and u.created_at < ${to}
        -- Admins are the people running the app, not customers.
        and not exists (select 1 from admin where admin.user_id = u.id)
      union all
      select id, signed_up_at from revenue_archive_account
      where signed_up_at >= ${lowest} and signed_up_at < ${to}
    ),
    marked as (
      select s.created_at, f.first_paid,
        s.created_at >= ${cohortFrom} as cohort,
        s.created_at >= ${overallFrom} and s.created_at < ${overallTo} as overall,
        f.first_paid < s.created_at + interval '30 days' as within_30d,
        s.created_at + interval '30 days' <= ${now} as matured
      from signups s left join firsts f on f.user_id = s.user_id
    )
    select to_char(date_trunc('month', created_at at time zone 'UTC'), 'YYYY-MM') as month,
      count(*) filter (where cohort) as signups,
      count(*) filter (where cohort and matured) as matured,
      count(*) filter (where cohort and matured and within_30d) as paid_30d,
      count(first_paid) filter (where cohort) as paid,
      count(*) filter (where overall) as overall_signups,
      count(*) filter (where overall and within_30d) as overall_paid
    from marked group by 1 order by 1`);
  const cohorts = result.rows
    .filter((row) => num(row.signups) > 0)
    .map(
      (row): ConversionCohort => ({
        month: String(row.month),
        signups: num(row.signups),
        matured: num(row.matured),
        paidWithin30d: num(row.paid_30d),
        paid: num(row.paid),
      }),
    );
  return {
    cohorts,
    overall: {
      signups: result.rows.reduce(
        (sum, row) => sum + num(row.overall_signups),
        0,
      ),
      paid: result.rows.reduce((sum, row) => sum + num(row.overall_paid), 0),
    },
  };
}

/**
 * The range by plan: who was on each at its end and at any time in it,
 * their MRR at its end and their AI cost (each hour of use counted on the
 * plan the user was on then; none: free), and the subscription revenue
 * earned in it, month by month in proportion to the time (up to a month's
 * end: a renewal the provider is retrying has not been paid).
 */
async function planEconomics(source: string, from: Date, to: Date) {
  const [current, inRange, costs, earned] = await Promise.all([
    db.execute<Row>(sql`
      with ${paidMonths(source)}
      select plan, interval, count(distinct user_id) as subscribers,
        coalesce(sum(mrr), 0) as mrr
      from paid where start < ${to} and finish >= ${to}
      group by 1, 2`),
    db.execute<Row>(sql`
      with ${paidMonths(source)}
      select plan, interval, count(distinct user_id) as subscribers
      from paid where start < ${to} and finish > ${from}
      group by 1, 2`),
    db.execute<Row>(sql`
      with ${paidMonths(source)},
      used as (
        select user_id, date_trunc('hour', created_at) as hour,
          sum(cost_nano_usd) as cost
        from charge
        where created_at >= ${from} and created_at < ${to}
          and cost_nano_usd is not null
        group by 1, 2
      )
      select m.plan, m.interval, coalesce(sum(u.cost), 0) as cost
      from used u left join lateral (
        -- The plan in force during the hour (the later one at a change).
        select plan, interval from paid
        where paid.user_id = u.user_id
          and paid.start < u.hour + interval '1 hour' and paid.finish > u.hour
        order by paid.start desc
        limit 1
      ) m on true
      group by 1, 2`),
    db.execute<Row>(sql`
      with ${paidMonths(source)}
      select ${servedCents(from, to)} as cents
      from paid where start < ${to} and finish > ${from}`),
  ]);
  const key = (row: Row) => `${row.plan}:${row.interval}`;
  const mix = new Map<string, PlanMix>();
  const entry = (row: Row) => {
    const plan = row.plan as PlanId;
    const interval = row.interval as BillingInterval;
    let item = mix.get(key(row));
    if (!item) {
      item = {
        plan,
        interval,
        subscribers: 0,
        mrrCents: 0,
        costNanoUsd: 0,
        subscribersInRange: 0,
      };
      mix.set(key(row), item);
    }
    return item;
  };
  for (const row of current.rows) {
    const item = entry(row);
    item.subscribers = num(row.subscribers);
    item.mrrCents = num(row.mrr);
  }
  for (const row of inRange.rows) {
    entry(row).subscribersInRange = num(row.subscribers);
  }
  let total = 0;
  let free = 0;
  for (const row of costs.rows) {
    const cost = num(row.cost);
    total += cost;
    if (row.plan === null) {
      free += cost;
    } else {
      entry(row).costNanoUsd = cost;
    }
  }
  const rank = (item: PlanMix) =>
    PLAN_IDS.indexOf(item.plan) * BILLING_INTERVALS.length +
    BILLING_INTERVALS.indexOf(item.interval);
  return {
    plans: [...mix.values()].sort((a, b) => rank(a) - rank(b)),
    costNanoUsd: total,
    freeCostNanoUsd: free,
    earnedCents: Math.round(num(earned.rows[0]?.cents)),
  };
}

type AtRisk = NonNullable<AdminRevenue["atRisk"]>;

async function atRisk(source: string): Promise<AtRisk> {
  const live = sql.join(
    LIVE_STATUSES.map((status) => sql`${status}`),
    sql`, `,
  );
  const result = await db.execute<Row>(sql`
    select status, plan, interval, pending_plan, pending_interval,
      count(*) as n
    from billing_subscription
    where source = ${source} and status in (${live})
    group by 1, 2, 3, 4, 5`);
  const risk: AtRisk = {
    canceling: { subscribers: 0, mrrCents: 0 },
    paymentFailing: { subscribers: 0, mrrCents: 0 },
    pendingChanges: { subscribers: 0, mrrChangeCents: 0 },
  };
  for (const row of result.rows) {
    const n = num(row.n);
    const choice = {
      plan: row.plan as PlanId,
      interval: row.interval as BillingInterval,
    };
    const mrr = monthlyRecurringCents(choice) * n;
    const status = String(row.status);
    if (status === "scheduled_cancel") {
      risk.canceling.subscribers += n;
      risk.canceling.mrrCents += mrr;
    } else if (status === "past_due") {
      risk.paymentFailing.subscribers += n;
      risk.paymentFailing.mrrCents += mrr;
    } else if (
      PAID_STATUSES.includes(status) &&
      row.pending_plan &&
      row.pending_interval
    ) {
      const next = monthlyRecurringCents({
        plan: row.pending_plan as PlanId,
        interval: row.pending_interval as BillingInterval,
      });
      // Only a change that lowers MRR is a risk (Plus yearly → Pro
      // monthly is not an upgrade, but pays more).
      if (next * n < mrr) {
        risk.pendingChanges.subscribers += n;
        risk.pendingChanges.mrrChangeCents += next * n - mrr;
      }
    }
  }
  return risk;
}

/** The first paid month or account there is: where "all time" starts. */
async function earliestData(source: string): Promise<Date | null> {
  const result = await db.execute<{ at: string | Date | null }>(sql`
    select least(
      (select min(a.period_start) from billing_allowance a
        join billing_subscription s on s.id = a.subscription_id
        where s.source = ${source}),
      (select min(period_start) from revenue_archive_month
        where source = ${source}),
      (select min(created_at) from "user"),
      (select min(signed_up_at) from revenue_archive_account)
    ) as at`);
  const at = result.rows[0]?.at;
  return at ? new Date(at) : null;
}

/** MRR and subscribers now and 30 days ago: the overview's two figures. */
export async function getRevenueHeadline(
  admin: AdminContext,
  now = new Date(),
) {
  assertAdmin(admin);
  const source = billingSource();
  const [current, previous] = await Promise.all([
    mrrAt(source, now),
    mrrAt(source, new Date(now.getTime() - 30 * DAY_MS)),
  ]);
  return { ...current, previous };
}

export type RevenueHeadline = Awaited<ReturnType<typeof getRevenueHeadline>>;

export async function getAdminRevenue(
  admin: AdminContext,
  range: RevenueRange,
  now = new Date(),
): Promise<AdminRevenue> {
  assertAdmin(admin);
  const source = billingSource();
  const earliest =
    "preset" in range && range.preset === "all"
      ? await earliestData(source)
      : null;
  const window = revenueWindow(range, now, earliest);
  const { from, to } = window;
  // Each period's start, then the range's end.
  const points = [...window.starts, to];
  // Cohorts are by month: whole months, from the one the range begins in.
  const cohortFrom = utcMonthStart(from);
  const [moves, packs, cohorts, conversions, economics, risk] =
    await Promise.all([
      movements(source, points),
      packSales(source, from, to),
      retentionCohorts(source, cohortFrom, to, now),
      conversion(source, cohortFrom, from, to, now),
      planEconomics(source, from, to),
      window.current ? atRisk(source) : null,
    ]);
  // Retention from the range's start, or from the first period start with
  // anyone paying when nobody paid at the start.
  const retentionPoint = moves.findIndex(
    (row, k) => k < points.length - 1 && num(row.mrr) > 0,
  );
  const retentionStart =
    retentionPoint === -1 ? undefined : window.starts[retentionPoint];
  const retention = retentionStart
    ? await windowRetention(source, retentionStart, to)
    : null;
  const starts = window.starts.map(dayKey);
  const first = moves[0] ?? {};
  const last = moves.at(-1) ?? {};
  return {
    window: {
      firstDay: window.firstDay,
      lastDay: window.lastDay,
      days: windowDays(window),
      bucket: window.bucket,
      current: window.current,
    },
    mrrCents: num(last.mrr),
    subscribers: num(last.subscribers),
    start: { mrrCents: num(first.mrr), subscribers: num(first.subscribers) },
    periods: starts.map((start, index): RevenuePeriod => {
      const begin = moves[index] ?? {};
      const end = moves[index + 1] ?? {};
      return {
        start,
        startMrrCents: num(begin.mrr),
        startSubscribers: num(begin.subscribers),
        mrrCents: num(end.mrr),
        subscribers: num(end.subscribers),
        newCents: num(end.new_mrr),
        expansionCents: num(end.more_mrr),
        reactivationCents: num(end.back_mrr),
        contractionCents: num(end.less_mrr),
        churnCents: num(end.gone_mrr),
        newSubscribers: num(end.new_count),
        reactivatedSubscribers: num(end.back_count),
        churnedSubscribers: num(end.gone_count),
      };
    }),
    retention:
      retention && retentionStart
        ? {
            since: dayKey(retentionStart),
            net: retention.net,
            gross: retention.gross,
          }
        : null,
    conversion: conversions.overall,
    conversionCohorts: conversions.cohorts,
    retentionCohorts: cohorts,
    plans: economics.plans,
    totals: {
      revenueCents: economics.earnedCents + packs.cents,
      packCents: packs.cents,
      packOrders: packs.orders,
      costNanoUsd: economics.costNanoUsd,
      freeCostNanoUsd: economics.freeCostNanoUsd,
    },
    atRisk: risk,
  };
}
