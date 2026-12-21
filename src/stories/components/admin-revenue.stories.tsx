import { AdminRevenueView } from "@/components/admin/admin-revenue";
import { AdminRevenueRange } from "@/components/admin/admin-revenue-range";
import type { StoryFile } from "@/components/storyboard/types";
import {
  demoRevenue,
  emptyRevenue,
  pastQuarterRevenue,
  worstRevenue,
} from "@/stories/revenue-fixtures";

export const stories: StoryFile = {
  description:
    "The admin revenue page's body for a date range: key figures, MRR over the range (toggle to its movements), plans with their AI cost, what is at risk (a range that reaches today), and the conversion and retention cohorts. The range control sits beside the page title.",
  layout: "padded",
  stories: [
    {
      name: "Growing app",
      render: () => <AdminRevenueView revenue={demoRevenue} />,
    },
    {
      name: "Worst case",
      render: () => <AdminRevenueView revenue={worstRevenue} />,
    },
    {
      name: "Past quarter, by week",
      render: () => <AdminRevenueView revenue={pastQuarterRevenue} />,
    },
    {
      name: "Date range",
      render: () => (
        <AdminRevenueRange
          range={{ preset: "12m" }}
          firstDay={demoRevenue.window.firstDay}
          lastDay={demoRevenue.window.lastDay}
        />
      ),
    },
    {
      name: "Date range, custom",
      render: () => (
        <AdminRevenueRange
          range={{ from: "2026-07-01", to: "2026-09-30" }}
          firstDay="2026-07-01"
          lastDay="2026-09-30"
        />
      ),
    },
    {
      name: "Nobody paying yet",
      render: () => <AdminRevenueView revenue={emptyRevenue} />,
    },
  ],
};
