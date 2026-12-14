import { AdminDelta, AdminStat } from "@/components/admin/admin-stat";
import type { StoryFile } from "@/components/storyboard/types";
import { Progress } from "@/components/ui/progress";

function Grid({ children }: { children: React.ReactNode }) {
  return (
    <div className="grid w-full max-w-4xl grid-cols-2 gap-3 md:grid-cols-3">
      {children}
    </div>
  );
}

function Demo() {
  return (
    <Grid>
      <AdminStat
        label="Total users"
        value="1,284"
        delta={
          <AdminDelta current={1284} previous={1070} period="30 days ago" />
        }
        footer="214 joined in the last 30 days"
      />
      <AdminStat
        label="Active users · 7 days"
        value="512"
        delta={
          <AdminDelta current={470} previous={512} period="the 7 days before" />
        }
        footer="Today 143 · 30 days 868"
      />
      <AdminStat
        label="Spend today"
        value="$83.40"
        footer="of the $250.00 global daily cap"
      >
        <Progress size="sm" value={33} aria-label="Spend against the cap" />
      </AdminStat>
      <AdminStat
        label="Failure rate · 7 days"
        value="0.6%"
        delta={
          <AdminDelta
            current={31}
            previous={20}
            goodWhen="down"
            period="the 7 days before"
          />
        }
        footer="31 of 4,870 finished turns"
      />
      <AdminStat
        label="New users · today"
        value="7"
        delta={<AdminDelta current={7} previous={0} period="yesterday" />}
        footer="None the day before"
      />
      <AdminStat
        label="Running now"
        value="0"
        delta={<AdminDelta current={0} previous={0} period="an hour ago" />}
      />
    </Grid>
  );
}

function WorstCase() {
  return (
    <Grid>
      <AdminStat
        label="Total users across every workspace and region"
        value="12,345,678"
        delta={
          <AdminDelta current={12_345_678} previous={1} period="30 days ago" />
        }
        footer="1,234,567 joined in the last 30 days, most of them from the same three networks"
      />
      <AdminStat
        label="Spend today"
        value="$987,654.00"
        tone="danger"
        footer="of the $250.00 global daily cap"
      >
        <Progress
          size="sm"
          value={100}
          color="danger"
          aria-label="Spend against the cap"
        />
      </AdminStat>
      <AdminStat
        label="Failure rate · 7 days"
        value="99.99%"
        tone="danger"
        delta={
          <AdminDelta
            current={9_999}
            previous={1}
            goodWhen="down"
            period="the 7 days before"
          />
        }
        footer="9,999 of 10,000 finished turns"
      />
      <AdminStat
        label="Failure rate · 7 days"
        value="—"
        footer="No finished turns in the last 7 days"
      />
      <AdminStat label="Warning" value="4.2%" tone="warning" />
    </Grid>
  );
}

export const stories: StoryFile = {
  description:
    "A headline figure of the admin overview with its change against the previous period. The delta is colored by meaning (`goodWhen`), not by sign, and says so to screen readers.",
  layout: "padded",
  stories: [
    { name: "Demo", render: Demo },
    { name: "Worst case", render: WorstCase },
  ],
};
