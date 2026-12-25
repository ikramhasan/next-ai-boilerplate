import { useTranslations } from "next-intl";
import { Badge } from "@/components/ui/badge";
import {
  Widget,
  WidgetContent,
  WidgetHeader,
  WidgetTitle,
} from "@/components/ui/widget";
import { Link } from "@/i18n/navigation";
import type {
  AdminCancellation,
  AdminCancellations,
} from "@/lib/admin/cancellations";
import { PLANS } from "@/lib/billing/plans";
import { AdminNote } from "./admin-feedback";
import { AdminQueryPagination } from "./admin-pagination";
import { AdminUserIdentity } from "./admin-user-identity";
import { useAdminFormat } from "./use-admin-format";

/*
 * Why people cancelled, at the end of the revenue page and over its range:
 * how often each option was picked, and what each person answered.
 */

export function AdminCancellationsView({
  cancellations,
}: {
  cancellations: AdminCancellations;
}) {
  const t = useTranslations("admin.revenue.cancellations");
  const format = useAdminFormat();
  const { reasons, rows, total, page, pageSize, pageCount } = cancellations;
  return (
    <Widget data-slot="admin-cancellations">
      <WidgetHeader>
        <WidgetTitle>{t("title")}</WidgetTitle>
      </WidgetHeader>
      {total === 0 ? (
        <WidgetContent>
          <p className="text-muted-foreground text-sm">{t("empty")}</p>
        </WidgetContent>
      ) : (
        <WidgetContent className="flex flex-col gap-3 p-0">
          {reasons.length > 0 ? (
            <dl className="grid grid-cols-1 gap-x-8 gap-y-2 px-4 pt-4 text-sm sm:grid-cols-2 sm:px-5 lg:grid-cols-3">
              {reasons.map((item) => (
                <div
                  key={item.reason}
                  className="flex items-baseline justify-between gap-3"
                >
                  <dt className="min-w-0">{t(`reasons.${item.reason}`)}</dt>
                  <dd className="font-medium tabular-nums">
                    {format.count(item.count)}
                  </dd>
                </div>
              ))}
            </dl>
          ) : null}
          <ul className="flex flex-col">
            {rows.map((row) => (
              <Answer key={row.id} row={row} />
            ))}
          </ul>
          {pageCount > 1 ? (
            <div className="px-4 pb-4 sm:px-5">
              <AdminQueryPagination
                param="cancellations"
                page={page}
                pageCount={pageCount}
                pageSize={pageSize}
                total={total}
                noun="results"
              />
            </div>
          ) : null}
        </WidgetContent>
      )}
    </Widget>
  );
}

function Answer({ row }: { row: AdminCancellation }) {
  const t = useTranslations("admin.revenue");
  const format = useAdminFormat();
  return (
    <li
      data-slot="admin-cancellation"
      className="flex flex-col gap-2 border-separator-tertiary/50 border-t px-4 py-3.5 sm:flex-row sm:gap-5 sm:px-5"
    >
      <Link
        href={`/admin/users/${row.user.id}`}
        // Account pages are heavy and per request: open on click.
        prefetch={false}
        className="min-w-0 self-start rounded-xl outline-none hover:underline focus-visible:focus-ring max-sm:max-w-full sm:w-64 sm:shrink-0"
      >
        <AdminUserIdentity user={row.user} />
      </Link>
      <div className="flex min-w-0 flex-1 flex-col gap-1.5">
        <div className="flex flex-wrap items-center gap-x-2 gap-y-1 text-muted-foreground text-xs">
          <span>
            {t("plans.planName", {
              plan: PLANS[row.plan].name,
              interval: row.interval,
            })}
          </span>
          <span aria-hidden>·</span>
          <time
            dateTime={new Date(row.createdAt).toISOString()}
            className="whitespace-nowrap tabular-nums"
          >
            {format.date(row.createdAt)}
          </time>
          {row.resumed ? (
            <Badge variant="soft" color="success" size="sm">
              {t("cancellations.resumed")}
            </Badge>
          ) : null}
        </div>
        {row.reasons.length > 0 ? (
          <ul className="flex flex-wrap gap-1">
            {row.reasons.map((reason) => (
              <li key={reason}>
                <Badge variant="soft" size="sm">
                  {t(`cancellations.reasons.${reason}`)}
                </Badge>
              </li>
            ))}
          </ul>
        ) : null}
        {row.comment ? <AdminNote text={row.comment} /> : null}
      </div>
    </li>
  );
}
