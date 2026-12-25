import { useState } from "react";
import {
  type AdminChatListData,
  type AdminChatListRow,
  AdminUserChats,
} from "@/components/admin/admin-user-chats";
import { AdminUserChatsLink } from "@/components/admin/admin-user-detail";
import type { StoryFile } from "@/components/storyboard/types";
import { ADMIN_NOW } from "@/stories/admin-fixtures";

const USER_ID = "0193b2a4-0000-7000-8000-000000000001";
const HOUR = 60 * 60 * 1000;

function chatId(index: number): string {
  return `0193b2a4-0000-7000-8000-${String(index).padStart(12, "0")}`;
}

function row(
  index: number,
  patch: Partial<AdminChatListRow> = {},
): AdminChatListRow {
  return {
    id: chatId(index),
    title: "Plan a three-day trip to Lisbon",
    modelId: "claude-opus-5-6",
    createdAt: new Date(ADMIN_NOW.getTime() - (index + 2) * 9 * HOUR),
    lastMessageAt: new Date(ADMIN_NOW.getTime() - index * 9 * HOUR - 600_000),
    messageCount: 6,
    archived: false,
    running: false,
    ...patch,
  };
}

const DEMO: AdminChatListRow[] = [
  row(1, { title: "Explain how vector databases work", running: true }),
  row(2, { title: "Q3 board report: does the PDF agree?", messageCount: 14 }),
  row(3, { title: null, messageCount: 2 }),
  row(4, {
    title: "Draft a note to the team about Friday's launch",
    modelId: "claude-sonnet-5-6",
    archived: true,
  }),
  row(5),
];

const WORST: AdminChatListRow[] = [
  // The longest title the app stores (`MAX_TITLE_CHARS`, 120).
  row(1, {
    title:
      "Quarterly planning for the Northwind Industries enterprise migration: budgets, owners, risks, and the timeline for Q1 2027",
    running: true,
    archived: true,
    messageCount: 1_284,
  }),
  row(2, { title: null, messageCount: 1 }),
  row(3, {
    title: "Ü",
    modelId: "claude-some-retired-model-2024-01-01",
    messageCount: 0,
  }),
  row(4, {
    title:
      "https://northwind-industries-holdings.example.com/very/long/path/that/has/no/spaces/at/all/to/break/on",
  }),
  row(5, { title: "日本語のタイトル：来週の会議の準備について" }),
  ...Array.from({ length: 20 }, (_, index) => row(index + 6)),
];

function list(
  rows: AdminChatListRow[],
  patch: Partial<AdminChatListData> = {},
): AdminChatListData {
  return {
    rows,
    total: rows.length,
    page: 1,
    pageSize: 25,
    pageCount: 1,
    ...patch,
  };
}

/** Pages switch locally here; in the app they live in `?page=`. */
function Chats({ data }: { data: AdminChatListData }) {
  const [page, setPage] = useState(data.page);
  return (
    <div className="w-full max-w-6xl">
      <AdminUserChats
        userId={USER_ID}
        list={{ ...data, page }}
        now={ADMIN_NOW}
        hrefFor={(next) => `?page=${next}`}
        onPage={setPage}
        onRunDetails={() => undefined}
      />
    </div>
  );
}

export const stories: StoryFile = {
  description:
    "One user's chats for an admin: title (or Untitled), last message, started, messages (all versions), model, archived, and whether an answer is being written. Opening the list and each chat is recorded in the audit log, so rows open on click, never on hover. Also the link card on the user's page, which shows only a count.",
  layout: "padded",
  stories: [
    { name: "Demo", render: () => <Chats data={list(DEMO)} /> },
    {
      name: "Worst case",
      description:
        "A 120-character title, untitled, one letter, an unbreakable URL, CJK, an unknown model, and 500 chats in pages.",
      render: () => (
        <Chats data={list(WORST, { total: 500, pageCount: 20, page: 1 })} />
      ),
    },
    {
      name: "No chats",
      render: () => <Chats data={list([], { total: 0 })} />,
    },
    {
      name: "Past the last page",
      render: () => (
        <Chats data={list([], { total: 12, page: 9, pageCount: 1 })} />
      ),
    },
    {
      name: "Link on the user page",
      render: () => (
        <div className="flex w-full max-w-5xl flex-col gap-4">
          <AdminUserChatsLink userId={USER_ID} chats={128} />
          <AdminUserChatsLink userId={USER_ID} chats={1} />
          <AdminUserChatsLink userId={USER_ID} chats={0} />
        </div>
      ),
    },
  ],
};
