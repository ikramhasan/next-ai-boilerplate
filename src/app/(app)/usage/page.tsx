import type { Metadata } from "next";
import { Suspense } from "react";
import { UsageDashboard } from "@/components/usage/usage-dashboard";
import {
  UsagePageFrame,
  UsagePageHeader,
} from "@/components/usage/usage-page-header";
import {
  parseUsageRange,
  usageRangeWindow,
} from "@/components/usage/usage-range";
import { UsageDashboardSkeleton } from "@/components/usage/usage-skeleton";
import { getTodaySpend, getUsageSummary } from "@/lib/ai/chat/data";
import { requireUser } from "@/lib/auth/session";

export const metadata: Metadata = { title: "Usage" };

/*
 * The title prerenders with the shell; the figures need the session and
 * `?range=`, so they stream in behind their own Suspense with a skeleton
 * of the same layout (see `src/app/settings/layout.tsx`).
 */
export default function UsagePage({ searchParams }: PageProps<"/usage">) {
  return (
    <UsagePageFrame>
      <UsagePageHeader />
      <Suspense fallback={<UsageDashboardSkeleton />}>
        <Usage searchParams={searchParams} />
      </Suspense>
    </UsagePageFrame>
  );
}

async function Usage({
  searchParams,
}: {
  searchParams: PageProps<"/usage">["searchParams"];
}) {
  const user = await requireUser("/usage");
  const range = parseUsageRange((await searchParams).range);
  const now = new Date();
  const [summary, today] = await Promise.all([
    getUsageSummary(user.id, usageRangeWindow(range, now)),
    getTodaySpend(user.id, now),
  ]);
  return <UsageDashboard range={range} summary={summary} today={today} />;
}
