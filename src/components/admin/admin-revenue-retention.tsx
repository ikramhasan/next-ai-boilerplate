"use client";

import { useTranslations } from "next-intl";
import { useState } from "react";
import { Empty, EmptyHeader, EmptyTitle } from "@/components/ui/empty";
import { HorizontalScroll } from "@/components/ui/horizontal-scroll";
import { ToggleGroup, ToggleGroupItem } from "@/components/ui/toggle-group";
import {
  Widget,
  WidgetContent,
  WidgetHeader,
  WidgetTitle,
} from "@/components/ui/widget";
import type { RetentionCohort } from "@/lib/admin/revenue";
import { useAdminFormat } from "./use-admin-format";

/*
 * Retention by first paid month: each row a cohort, each column the
 * months since each one's first payment, each cell the share still paying
 * (subscribers) or the share of their first month's MRR still paid
 * (revenue, which upgrades can take past 100%). Only months the whole
 * cohort has reached are shown.
 */

type View = "subscribers" | "revenue";
const VIEWS: readonly View[] = ["subscribers", "revenue"];

/** The tint of a cell: stronger the more is kept, capped for legibility. */
function tint(share: number): string {
  const strength = Math.round(Math.max(0, Math.min(1, share)) * 40);
  return `color-mix(in oklab, var(--primary) ${strength}%, transparent)`;
}

function keptShare(
  view: View,
  cohort: RetentionCohort,
  cell: RetentionCohort["cells"][number],
): number {
  if (view === "subscribers") {
    return cohort.size > 0 ? cell.subscribers / cohort.size : 0;
  }
  return cohort.startMrrCents > 0 ? cell.mrrCents / cohort.startMrrCents : 0;
}

export function AdminRevenueRetention({
  cohorts,
}: {
  cohorts: readonly RetentionCohort[];
}) {
  const t = useTranslations("admin.revenue.retention");
  const format = useAdminFormat();
  const [view, setView] = useState<View>("subscribers");
  const offsets = Math.max(1, ...cohorts.map((cohort) => cohort.cells.length));
  return (
    <Widget>
      <WidgetHeader className="flex-wrap gap-y-1 py-1">
        <WidgetTitle>{t("title")}</WidgetTitle>
        {cohorts.length > 0 ? (
          <ToggleGroup
            aria-label={t("view")}
            size="sm"
            value={[view]}
            onValueChange={(values: unknown[]) => {
              const next = VIEWS.find((entry) => values.includes(entry));
              if (next) {
                setView(next);
              }
            }}
            className="rounded-3xl bg-default"
          >
            {VIEWS.map((entry) => (
              <ToggleGroupItem key={entry} value={entry} className="px-3">
                {t(`views.${entry}`)}
              </ToggleGroupItem>
            ))}
          </ToggleGroup>
        ) : null}
      </WidgetHeader>
      <WidgetContent className="p-0">
        {cohorts.length === 0 ? (
          <Empty size="sm">
            <EmptyHeader>
              <EmptyTitle>{t("empty")}</EmptyTitle>
            </EmptyHeader>
          </Empty>
        ) : (
          <HorizontalScroll>
            <table className="w-full border-separate border-spacing-0.5 p-2 text-xs tabular-nums">
              <thead>
                <tr className="text-muted-foreground">
                  <th
                    scope="col"
                    className="px-2 py-1.5 text-start font-medium"
                  >
                    {t("cohort")}
                  </th>
                  <th scope="col" className="px-2 py-1.5 text-end font-medium">
                    {t("size")}
                  </th>
                  {Array.from({ length: offsets }, (_, offset) => (
                    <th
                      // biome-ignore lint/suspicious/noArrayIndexKey: the offset is the identity.
                      key={offset}
                      scope="col"
                      title={t("offsetLong", { offset })}
                      className="min-w-11 px-1 py-1.5 text-center font-medium"
                    >
                      <span aria-hidden>{t("offset", { offset })}</span>
                      <span className="sr-only">
                        {t("offsetLong", { offset })}
                      </span>
                    </th>
                  ))}
                </tr>
              </thead>
              <tbody>
                {cohorts.map((cohort) => (
                  <tr key={cohort.month}>
                    <th
                      scope="row"
                      className="whitespace-nowrap px-2 py-1.5 text-start font-medium text-foreground"
                    >
                      {format.month(cohort.month)}
                    </th>
                    <td className="px-2 py-1.5 text-end text-muted-foreground">
                      {view === "subscribers"
                        ? format.count(cohort.size)
                        : format.money(cohort.startMrrCents)}
                    </td>
                    {Array.from({ length: offsets }, (_, offset) => {
                      const cell = cohort.cells[offset];
                      if (!cell) {
                        // biome-ignore lint/suspicious/noArrayIndexKey: the offset is the identity.
                        return <td key={offset} />;
                      }
                      const share = keptShare(view, cohort, cell);
                      return (
                        <td
                          // biome-ignore lint/suspicious/noArrayIndexKey: the offset is the identity.
                          key={offset}
                          className="rounded-md px-1 py-1.5 text-center text-foreground"
                          style={{ backgroundColor: tint(share) }}
                          title={
                            view === "subscribers"
                              ? t("cellSubscribers", {
                                  count: cell.subscribers,
                                  size: cohort.size,
                                })
                              : t("cellRevenue", {
                                  mrr: format.money(cell.mrrCents),
                                })
                          }
                        >
                          {format.share(share)}
                        </td>
                      );
                    })}
                  </tr>
                ))}
              </tbody>
            </table>
          </HorizontalScroll>
        )}
      </WidgetContent>
    </Widget>
  );
}
