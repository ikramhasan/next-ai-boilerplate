import { useTranslations } from "next-intl";
import { Skeleton } from "@/components/ui/skeleton";
import {
  Widget,
  WidgetContent,
  WidgetHeader,
  WidgetTitle,
} from "@/components/ui/widget";
import { UsageToolbar } from "./usage-dashboard";

/*
 * The usage page while the session and figures load: the same widgets,
 * titles and heights as `UsageDashboard` with usage, so nothing moves when
 * the numbers arrive. Each block is one line of the real content.
 */

function Line({ className }: { className: string }) {
  return <Skeleton animation="none" className={className} />;
}

export function UsageDashboardSkeleton() {
  const t = useTranslations("usage");
  return (
    <div className="@container flex flex-col gap-3" aria-busy>
      <span className="sr-only">{t("loading")}</span>
      <UsageToolbar />
      <Skeleton className="flex flex-col gap-3 bg-transparent">
        <div className="grid grid-cols-1 gap-3 @4xl:grid-cols-3">
          <Widget className="@4xl:col-span-2">
            <WidgetHeader>
              <WidgetTitle>{t("summary.title")}</WidgetTitle>
            </WidgetHeader>
            <WidgetContent className="flex flex-col gap-5">
              <div className="flex flex-col gap-1">
                <Line className="my-0.5 h-3 w-10" />
                <Line className="my-1 h-10 w-40" />
              </div>
              <div className="grid grid-cols-3 gap-x-4 border-t border-separator pt-4">
                {["tokens", "calls", "cache"].map((key) => (
                  <div key={key} className="flex flex-col gap-0.5">
                    <Line className="my-0.5 h-3 w-16" />
                    <Line className="my-1 h-5 w-14" />
                    <Line className="my-0.5 h-3 w-20 max-w-full" />
                  </div>
                ))}
              </div>
            </WidgetContent>
          </Widget>
          <Widget>
            <WidgetHeader>
              <WidgetTitle>{t("today.title")}</WidgetTitle>
            </WidgetHeader>
            <WidgetContent className="flex flex-col gap-4">
              <div className="flex flex-col gap-1">
                <Line className="my-0.5 h-3 w-24" />
                <Line className="my-1 h-7 w-32" />
              </div>
              <Line className="h-2 w-full" />
              <Line className="my-0.5 h-4 w-36" />
            </WidgetContent>
          </Widget>
        </div>
        <Widget>
          <WidgetHeader>
            <WidgetTitle>{t("tokens.title")}</WidgetTitle>
          </WidgetHeader>
          <WidgetContent className="flex flex-col gap-4">
            <Line className="h-2 w-full rounded-full" />
            <div className="grid grid-cols-2 gap-x-4 gap-y-4 @xl:grid-cols-4">
              {["input", "read", "write", "output"].map((key) => (
                <div key={key} className="flex flex-col gap-0.5">
                  <Line className="my-0.5 h-3 w-20" />
                  <Line className="my-1 h-5 w-16" />
                  <Line className="my-0.5 h-3 w-24 max-w-full" />
                </div>
              ))}
            </div>
          </WidgetContent>
        </Widget>
        <Widget>
          <WidgetHeader className="py-1">
            <WidgetTitle>{t("chart.title")}</WidgetTitle>
            <div className="h-9 w-[8.5rem] rounded-3xl bg-default md:h-8" />
          </WidgetHeader>
          <WidgetContent className="flex flex-col gap-3 px-2 pb-2 @lg:px-4 @lg:pb-4">
            <Line className="mx-2 my-1 h-3 w-36 @lg:mx-0" />
            <Line className="h-60 w-full rounded-lg" />
          </WidgetContent>
          <div className="h-[2.875rem]" />
        </Widget>
        <Widget>
          <WidgetHeader>
            <WidgetTitle>{t("models.title")}</WidgetTitle>
          </WidgetHeader>
          <WidgetContent className="p-0">
            <div className="h-9 rounded-2xl bg-surface-secondary" />
            {["opus", "sonnet", "fable", "haiku"].map((key) => (
              <div
                key={key}
                className="flex h-[45px] items-center border-b border-separator-tertiary/50 px-4 last:border-b-0"
              >
                <Line className="h-4 w-full" />
              </div>
            ))}
          </WidgetContent>
        </Widget>
      </Skeleton>
    </div>
  );
}
