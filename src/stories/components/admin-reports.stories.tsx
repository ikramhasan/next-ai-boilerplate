import { AdminReports } from "@/components/admin/admin-reports";
import type { StoryFile } from "@/components/storyboard/types";
import type { AdminReportFilters } from "@/lib/admin/filters";
import type { AdminReportEntry } from "@/lib/admin/share-reports";
import { MAX_REPORT_NOTE_CHARS } from "@/lib/sharing/limits";
import {
  ADMIN_NOW,
  demoRows,
  fakeReportHandlers,
  worstRows,
} from "@/stories/admin-fixtures";

const owners = [...demoRows, ...worstRows].map(({ id, name, email }) => ({
  id,
  name,
  email,
}));
const FALLBACK = { id: "x", name: "Ada", email: "ada@example.com" };

const at = (hours: number) =>
  new Date(new Date(ADMIN_NOW).getTime() - hours * 3_600_000).toISOString();

type Report = Omit<AdminReportEntry["reports"][number], "id">;

const entry = (
  index: number,
  {
    reports = [{ reason: "scam", note: null, at: at(index) }],
    ...item
  }: Partial<Omit<AdminReportEntry, "reports">> & { reports?: Report[] },
): AdminReportEntry => ({
  reports: reports.map((report, id) => ({ id: String(id), ...report })),
  owner: owners[index % owners.length] ?? FALLBACK,
  chatId: `01a27465-0000-7000-8000-00000000000${index}`,
  messageId: `01a27465-0000-7000-8000-00000000001${index}`,
  link: "public",
  restorable: false,
  resolvedAt: null,
  ...item,
});

const open: AdminReportEntry[] = [
  entry(1, {
    reports: [
      {
        reason: "private",
        note: "My home address and phone number are in the second answer.",
        at: at(1),
      },
      { reason: "private", note: null, at: at(3) },
      { reason: "harassment", note: "It names a colleague.", at: at(4) },
      { reason: "other", note: null, at: at(9) },
      { reason: "harmful", note: null, at: at(11) },
    ],
  }),
  entry(2, { link: "restricted" }),
  entry(3, {
    link: "none",
    reports: [{ reason: "sexual", note: null, at: at(30) }],
  }),
];

const worst: AdminReportEntry[] = worstRows
  .slice(0, 3)
  .map(({ id, name, email }, index) =>
    entry(index + 4, {
      owner: { id, name, email },
      reports: Array.from({ length: 20 }, (_, report) => ({
        reason: "harmful" as const,
        note:
          report % 2 === 0
            ? "w".repeat(MAX_REPORT_NOTE_CHARS)
            : "<script>alert(1)</script> 東京 🗂️\n\nhttps://example.com",
        at: at(report),
      })),
    }),
  );

function List({
  rows,
  status = "open",
}: {
  rows: AdminReportEntry[];
  status?: AdminReportFilters["status"];
}) {
  return (
    <AdminReports
      list={{ rows, total: rows.length, page: 1, pageSize: 25, pageCount: 1 }}
      filters={{ status, page: 1, pageSize: 25 }}
      handlers={fakeReportHandlers()}
      hrefWith={(params) => `?${params}`}
      onChange={() => undefined}
    />
  );
}

export const stories: StoryFile = {
  description:
    "Public links viewers reported: the owner, what was said, and the decision (take the link down or dismiss; the password is `admin`). Nothing of the conversation shows here.",
  layout: "padded",
  stories: [
    { name: "Open", render: () => <List rows={open} /> },
    {
      name: "Taken down",
      render: () => (
        <List
          status="removed"
          rows={[
            entry(1, {
              link: "removed",
              restorable: true,
              resolvedAt: new Date(ADMIN_NOW),
            }),
            entry(2, { link: "public", resolvedAt: new Date(ADMIN_NOW) }),
          ]}
        />
      ),
    },
    { name: "None", render: () => <List rows={[]} /> },
    { name: "Worst case", render: () => <List rows={worst} /> },
  ],
};
