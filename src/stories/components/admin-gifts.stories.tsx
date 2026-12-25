import { AdminGifts } from "@/components/admin/admin-gifts";
import type { StoryFile } from "@/components/storyboard/types";
import type { AdminGiftList, AdminGiftRow } from "@/lib/admin/gifts";
import { ADMIN_NOW, fakeGiftHandlers } from "@/stories/admin-fixtures";

const DAY = 24 * 60 * 60 * 1000;
const at = (days: number) =>
  new Date(new Date(ADMIN_NOW).getTime() + days * DAY);

const CREDITS = 500_000_000;

const GIFTS: Partial<AdminGiftRow>[] = [
  { name: "Spring launch", used: 214, total: 1000, expiresAt: at(20) },
  {
    name: "Partner: Northwind",
    codeCount: 200,
    used: 38,
    total: 200,
    hint: null,
  },
  { name: "Sorry for the outage", status: "usedUp", used: 1, total: 1 },
  { name: "Winter launch", status: "expired", expiresAt: at(-30), used: 87 },
  { name: "Leaked on a forum", status: "ended", used: 61 },
];

const row = (gift: Partial<AdminGiftRow>, index: number): AdminGiftRow => ({
  id: `01a27465-0000-7000-8000-00000000001${index}`,
  name: "",
  creditMicros: CREDITS,
  codeCount: 1,
  used: 0,
  total: 100,
  status: "active",
  createdAt: at(-index),
  expiresAt: null,
  hint: "K7M2",
  ...gift,
});

function Gifts({
  gifts,
  match = null,
  q,
}: {
  gifts: Partial<AdminGiftRow>[];
  match?: AdminGiftList["match"];
  q?: string;
}) {
  return (
    <AdminGifts
      list={{
        rows: gifts.map(row),
        match,
        total: gifts.length,
        page: 1,
        pageSize: 25,
        pageCount: 1,
        markupBps: 7500,
      }}
      filters={{ q, page: 1, pageSize: 25 }}
      handlers={fakeGiftHandlers()}
      hrefFor={() => "?"}
      onChange={() => undefined}
    />
  );
}

export const stories: StoryFile = {
  description:
    "Gift codes in the admin area: every gift and how much of it is used. “New gift code” makes one and shows its codes once; an active one can be ended (the password is `admin`).",
  layout: "padded",
  stories: [
    { name: "Gifts", render: () => <Gifts gifts={GIFTS} /> },
    { name: "None yet", render: () => <Gifts gifts={[]} /> },
    {
      name: "A code searched for",
      render: () => (
        <Gifts
          gifts={GIFTS.slice(1, 2)}
          q="K7M2-9QXR-ABCD-2345"
          match={{
            hint: "2345",
            used: true,
            redeemedBy: { id: "1", email: "ada@example.com", at: at(-2) },
          }}
        />
      ),
    },
    {
      name: "Worst case",
      render: () => (
        <Gifts
          gifts={[
            {
              name: "Unbreakable".repeat(9),
              creditMicros: CREDITS * 20,
              used: 99_999,
              total: 100_000,
              expiresAt: at(300),
            },
          ]}
          q="x"
          match={{
            hint: "2345",
            used: true,
            redeemedBy: {
              id: "1",
              email: `${"x".repeat(80)}@example.com`,
              at: at(-2),
            },
          }}
        />
      ),
    },
  ],
};
