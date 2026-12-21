import { useTranslations } from "next-intl";
import { Empty, EmptyHeader, EmptyTitle } from "@/components/ui/empty";
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@/components/ui/table";
import {
  Widget,
  WidgetContent,
  WidgetHeader,
  WidgetTitle,
} from "@/components/ui/widget";
import type { AdminRevenue } from "@/lib/admin/revenue";
import {
  grossMargin,
  monthlyChurn,
  netNewMrr,
  ratio,
  revenuePerSubscriber,
  totalMovements,
} from "@/lib/admin/revenue-math";
import { PLANS } from "@/lib/billing/plans";
import { AdminRevenueChart } from "./admin-revenue-chart";
import { AdminRevenueRetention } from "./admin-revenue-retention";
import { AdminDelta, AdminStat } from "./admin-stat";
import { useAdminFormat } from "./use-admin-format";

/*
 * The revenue page, from plain props (the page passes `getAdminRevenue`,
 * stories pass fixtures), for the range chosen above it: the figures an
 * operator checks (MRR and subscribers at its end against its start, net
 * new MRR, monthly churn, conversion, retention, margin after AI cost,
 * credit packs), MRR over the range, the plans with what their people
 * cost, what is at risk (a range that reaches today), and the conversion
 * and retention cohorts. Definitions: `revenue-math.ts`.
 */

/** Monthly subscriber churn: 5% is worth a look, 10% is a problem. */
function churnTone(rate: number | null): "default" | "warning" | "danger" {
  if (rate === null || rate < 0.05) {
    return "default";
  }
  return rate >= 0.1 ? "danger" : "warning";
}

/** Margin after AI cost: under half is thin, under zero loses money. */
function marginTone(margin: number | null): "default" | "warning" | "danger" {
  if (margin === null || margin >= 0.5) {
    return "default";
  }
  return margin < 0 ? "danger" : "warning";
}

export function AdminRevenueView({ revenue }: { revenue: AdminRevenue }) {
  const t = useTranslations("admin.revenue");
  const format = useAdminFormat();
  const moves = totalMovements(revenue.periods);
  const netNew = netNewMrr(moves);
  const churn = monthlyChurn(revenue.periods, revenue.window.days);
  const perSubscriber = revenuePerSubscriber(
    revenue.mrrCents,
    revenue.subscribers,
  );
  const { totals, retention } = revenue;
  const margin = grossMargin(totals.revenueCents, totals.costNanoUsd);
  const conversion = ratio(revenue.conversion.paid, revenue.conversion.signups);
  // "since" only when the range began before anyone paid.
  const retentionFooter = () => {
    if (!retention) {
      return null;
    }
    const rate = format.percent(retention.gross);
    return retention.since === revenue.window.firstDay
      ? t("grossRetention", { rate })
      : t("grossRetentionSince", {
          rate,
          date: format.dayParam(retention.since),
        });
  };
  const signed = (cents: number) =>
    cents > 0 ? `+${format.money(cents)}` : format.money(cents);
  const signedShort = (cents: number) =>
    cents > 0 ? `+${format.moneyShort(cents)}` : format.moneyShort(cents);
  return (
    <div className="flex flex-col gap-6">
      <section aria-label={t("keyFigures")} className="@container">
        <div className="grid grid-cols-2 gap-3 @4xl:grid-cols-4">
          <AdminStat
            label={t("mrr")}
            value={format.moneyShort(revenue.mrrCents)}
            delta={
              <AdminDelta
                current={revenue.mrrCents}
                previous={revenue.start.mrrCents}
                period={t("rangeStart")}
              />
            }
            footer={t("arr", {
              arr: format.moneyShort(revenue.mrrCents * 12),
            })}
          />
          <AdminStat
            label={t("subscribers")}
            value={format.count(revenue.subscribers)}
            delta={
              <AdminDelta
                current={revenue.subscribers}
                previous={revenue.start.subscribers}
                period={t("rangeStart")}
              />
            }
            footer={
              perSubscriber === null
                ? null
                : t("perSubscriber", {
                    amount: format.money(Math.round(perSubscriber)),
                  })
            }
          />
          <AdminStat
            label={t("netNew")}
            value={signedShort(netNew)}
            tone={netNew < 0 ? "danger" : "default"}
            footer={t("newAndChurned", {
              new: moves.newSubscribers,
              churned: moves.churnedSubscribers,
            })}
          />
          <AdminStat
            label={t("churn")}
            value={format.percent(churn.subscribers)}
            tone={churnTone(churn.subscribers)}
            footer={
              churn.revenue === null
                ? null
                : t("revenueChurn", { rate: format.percent(churn.revenue) })
            }
          />
          <AdminStat
            label={t("conversion")}
            value={format.percent(conversion)}
            footer={
              revenue.conversion.signups > 0
                ? t("conversionOf", {
                    paid: format.count(revenue.conversion.paid),
                    count: revenue.conversion.signups,
                  })
                : null
            }
          />
          <AdminStat
            label={t("netRetention")}
            value={format.percent(retention?.net ?? null)}
            footer={retentionFooter()}
          />
          <AdminStat
            label={t("margin")}
            value={format.percent(margin)}
            tone={marginTone(margin)}
            footer={t("costOfRevenue", {
              cost: format.moneyShort(
                Math.round(totals.costNanoUsd / 10_000_000),
              ),
              revenue: format.moneyShort(totals.revenueCents),
            })}
          />
          <AdminStat
            label={t("packs")}
            value={format.moneyShort(totals.packCents)}
            footer={t("packsSold", { count: totals.packOrders })}
          />
        </div>
      </section>
      <AdminRevenueChart
        periods={revenue.periods}
        bucket={revenue.window.bucket}
      />
      <div className="@container">
        <div className="grid grid-cols-1 gap-3 @4xl:grid-cols-3">
          <PlansTable
            revenue={revenue}
            className={revenue.atRisk ? "@4xl:col-span-2" : "@4xl:col-span-3"}
          />
          {revenue.atRisk ? (
            <AtRisk risk={revenue.atRisk} signed={signed} />
          ) : null}
        </div>
      </div>
      <div className="@container">
        <div className="grid grid-cols-1 gap-3 @4xl:grid-cols-3">
          <ConversionTable revenue={revenue} />
          <div className="min-w-0 @4xl:col-span-2">
            <AdminRevenueRetention cohorts={revenue.retentionCohorts} />
          </div>
        </div>
      </div>
    </div>
  );
}

function PlansTable({
  revenue,
  className,
}: {
  revenue: AdminRevenue;
  className?: string;
}) {
  const t = useTranslations("admin.revenue.plans");
  const format = useAdminFormat();
  const { plans, totals } = revenue;
  // A month's worth, beside MRR: the range's cost over its length.
  const monthly = (cost: number) => (cost * 30) / revenue.window.days;
  const perPerson = (cost: number, people: number) =>
    people > 0
      ? t("perSubscriber", { cost: format.cost(monthly(cost) / people) })
      : "";
  return (
    <Widget className={className}>
      <WidgetHeader>
        <WidgetTitle>{t("title")}</WidgetTitle>
      </WidgetHeader>
      <WidgetContent className="p-0">
        {plans.length === 0 && totals.freeCostNanoUsd === 0 ? (
          <Empty size="sm">
            <EmptyHeader>
              <EmptyTitle>{t("empty")}</EmptyTitle>
            </EmptyHeader>
          </Empty>
        ) : (
          <Table>
            <TableHeader>
              <TableRow>
                <TableHead>{t("plan")}</TableHead>
                <TableHead className="text-end">{t("subscribers")}</TableHead>
                <TableHead className="text-end">{t("mrr")}</TableHead>
                <TableHead className="text-end">{t("cost")}</TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {plans.map((item) => (
                <TableRow key={`${item.plan}:${item.interval}`}>
                  <TableCell className="font-medium">
                    {t("planName", {
                      plan: PLANS[item.plan].name,
                      interval: item.interval,
                    })}
                  </TableCell>
                  <TableCell className="text-end tabular-nums">
                    {format.count(item.subscribers)}
                  </TableCell>
                  <TableCell className="text-end tabular-nums">
                    {format.money(item.mrrCents)}
                  </TableCell>
                  <TableCell className="text-end tabular-nums">
                    <span className="flex flex-col items-end">
                      <span>{format.cost(monthly(item.costNanoUsd))}</span>
                      <span className="text-muted-foreground text-xs max-sm:hidden">
                        {perPerson(item.costNanoUsd, item.subscribersInRange)}
                      </span>
                    </span>
                  </TableCell>
                </TableRow>
              ))}
              <TableRow>
                <TableCell className="font-medium">{t("free")}</TableCell>
                <TableCell className="text-end text-muted-foreground">
                  —
                </TableCell>
                <TableCell className="text-end text-muted-foreground">
                  —
                </TableCell>
                <TableCell className="text-end tabular-nums">
                  {format.cost(monthly(totals.freeCostNanoUsd))}
                </TableCell>
              </TableRow>
            </TableBody>
          </Table>
        )}
      </WidgetContent>
    </Widget>
  );
}

function AtRisk({
  risk,
  signed,
}: {
  risk: NonNullable<AdminRevenue["atRisk"]>;
  signed: (cents: number) => string;
}) {
  const t = useTranslations("admin.revenue.atRisk");
  const format = useAdminFormat();
  const rows = [
    {
      key: "canceling",
      count: risk.canceling.subscribers,
      amount: format.money(-risk.canceling.mrrCents),
    },
    {
      key: "paymentFailing",
      count: risk.paymentFailing.subscribers,
      amount: format.money(-risk.paymentFailing.mrrCents),
    },
    {
      key: "pendingChanges",
      count: risk.pendingChanges.subscribers,
      amount: signed(risk.pendingChanges.mrrChangeCents),
    },
  ] as const;
  return (
    <Widget className="self-start">
      <WidgetHeader>
        <WidgetTitle>{t("title")}</WidgetTitle>
      </WidgetHeader>
      <WidgetContent className="p-2">
        <dl className="flex flex-col">
          {rows.map((row) => (
            <div
              key={row.key}
              data-quiet={row.count === 0 || undefined}
              className="flex items-baseline justify-between gap-3 rounded-xl px-2 py-2.5 text-sm data-quiet:text-muted-foreground"
            >
              <dt className="min-w-0 truncate">{t(row.key)}</dt>
              <dd className="flex shrink-0 items-baseline gap-2 tabular-nums">
                <span className="font-medium">{format.count(row.count)}</span>
                {row.count > 0 ? (
                  <span className="text-muted-foreground text-xs">
                    {t("perMonth", { amount: row.amount })}
                  </span>
                ) : null}
              </dd>
            </div>
          ))}
        </dl>
      </WidgetContent>
    </Widget>
  );
}

function ConversionTable({ revenue }: { revenue: AdminRevenue }) {
  const t = useTranslations("admin.revenue.conversionTable");
  const format = useAdminFormat();
  const cohorts = revenue.conversionCohorts.filter(
    (cohort) => cohort.signups > 0,
  );
  return (
    <Widget className="min-w-0 self-start">
      <WidgetHeader>
        <WidgetTitle>{t("title")}</WidgetTitle>
      </WidgetHeader>
      <WidgetContent className="p-0">
        {cohorts.length === 0 ? (
          <Empty size="sm">
            <EmptyHeader>
              <EmptyTitle>{t("empty")}</EmptyTitle>
            </EmptyHeader>
          </Empty>
        ) : (
          <Table>
            <TableHeader>
              <TableRow>
                <TableHead>{t("month")}</TableHead>
                <TableHead className="text-end">{t("signups")}</TableHead>
                <TableHead className="text-end">{t("within30d")}</TableHead>
                <TableHead className="text-end">{t("soFar")}</TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {cohorts.map((cohort) => (
                <TableRow key={cohort.month}>
                  <TableCell className="whitespace-nowrap font-medium">
                    {format.month(cohort.month)}
                  </TableCell>
                  <TableCell className="text-end tabular-nums">
                    {format.count(cohort.signups)}
                  </TableCell>
                  <TableCell className="text-end tabular-nums">
                    {format.percent(
                      ratio(cohort.paidWithin30d, cohort.matured),
                    )}
                  </TableCell>
                  <TableCell className="text-end tabular-nums">
                    {format.percent(ratio(cohort.paid, cohort.signups))}
                  </TableCell>
                </TableRow>
              ))}
            </TableBody>
          </Table>
        )}
      </WidgetContent>
    </Widget>
  );
}
