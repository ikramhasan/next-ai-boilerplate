"use client";

import { ArchiveIcon, ListTreeIcon } from "lucide-react";
import { useTranslations } from "next-intl";
import { type MouseEvent, useState } from "react";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import {
  Empty,
  EmptyDescription,
  EmptyHeader,
  EmptyTitle,
} from "@/components/ui/empty";
import { Spinner } from "@/components/ui/spinner";
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@/components/ui/table";
import { type AppHref, Link } from "@/i18n/navigation";
import { useAppRouter } from "@/i18n/use-app-router";
import {
  type AdminChatListOptions,
  adminChatListToParams,
} from "@/lib/admin/filters";
import { modelDisplayName } from "@/lib/ai/models";
import { AdminPagination } from "./admin-pagination";
import { AdminRunDetails, type RunDetailsChat } from "./admin-run-details";
import { useAdminFormat } from "./use-admin-format";
import { useAdminUrl } from "./use-admin-url";

/*
 * One user's chats as an admin sees them (`listAdminUserChats`): title,
 * when it started and last moved, how many messages (all versions), the
 * model, archived, and whether an answer is being written. Newest activity
 * first, paged with `?page=`. Opening the list was recorded; each chat
 * opens on click, never on hover (opening one is recorded too), and so do
 * its run details, from the button at the row's end.
 */

/** The fields of an `AdminChatRow` this needs (plain JSON in stories). */
export interface AdminChatListRow {
  id: string;
  title: string | null;
  modelId: string;
  createdAt: Date | string;
  lastMessageAt: Date | string;
  messageCount: number;
  archived: boolean;
  running: boolean;
}

export interface AdminChatListData {
  rows: readonly AdminChatListRow[];
  total: number;
  page: number;
  pageSize: number;
  pageCount: number;
}

function modelName(id: string): string {
  return modelDisplayName(id)?.replace(/^Claude /, "") ?? id;
}

function adminChatHref(userId: string, chatId: string): AppHref {
  return `/admin/users/${userId}/chats/${chatId}`;
}

const NUMERIC = "text-end tabular-nums whitespace-nowrap";

/** The title (or "Untitled") as the row's link, and its state. */
function ChatTitleCell({
  userId,
  row,
}: {
  userId: string;
  row: AdminChatListRow;
}) {
  const t = useTranslations("admin.userChats");
  return (
    <div className="flex min-w-0 flex-col gap-1">
      <Link
        href={adminChatHref(userId, row.id)}
        // Opening a chat is recorded: on click only, never when the link
        // is hovered or scrolls into view.
        prefetch={false}
        title={row.title ?? undefined}
        className={
          row.title
            ? "-m-1 line-clamp-2 rounded-lg p-1 font-medium text-foreground outline-none [overflow-wrap:anywhere] focus-visible:focus-ring"
            : "-m-1 rounded-lg p-1 text-muted-foreground italic outline-none focus-visible:focus-ring"
        }
      >
        {row.title ?? t("untitled")}
      </Link>
      {row.running || row.archived ? (
        <span className="flex flex-wrap gap-1">
          {row.running ? (
            <Badge variant="soft" color="accent" size="sm">
              {t("writing")}
            </Badge>
          ) : null}
          {row.archived ? (
            <Badge variant="secondary" size="sm">
              <ArchiveIcon aria-hidden />
              {t("archived")}
            </Badge>
          ) : null}
        </span>
      ) : null}
    </div>
  );
}

export function AdminUserChats({
  userId,
  list,
  now,
  pending = false,
  hrefFor,
  onPage,
  onRunDetails,
}: {
  userId: string;
  list: AdminChatListData;
  now: Date | number;
  pending?: boolean;
  hrefFor: (page: number) => string;
  onPage: (page: number) => void;
  onRunDetails: (chat: RunDetailsChat) => void;
}) {
  const t = useTranslations("admin.userChats");
  const tRuns = useTranslations("usage.runInspector");
  const format = useAdminFormat();
  const router = useAppRouter();
  const openRow = (event: MouseEvent<HTMLTableRowElement>, chatId: string) => {
    const target = event.target as HTMLElement;
    if (target.closest("a,button") || window.getSelection()?.toString()) {
      return;
    }
    const href = adminChatHref(userId, chatId);
    if (event.metaKey || event.ctrlKey) {
      window.open(href, "_blank", "noopener");
      return;
    }
    router.push(href);
  };

  if (list.total === 0) {
    return (
      <Empty className="rounded-3xl bg-surface-secondary">
        <EmptyHeader>
          <EmptyTitle>{t("emptyTitle")}</EmptyTitle>
          <EmptyDescription>{t("emptyDescription")}</EmptyDescription>
        </EmptyHeader>
      </Empty>
    );
  }
  return (
    <div className="flex flex-col gap-3">
      <div
        aria-busy={pending || undefined}
        data-pending={pending || undefined}
        className="relative transition-opacity duration-200 ease-out data-pending:opacity-60 motion-reduce:transition-none"
      >
        {pending ? (
          <span className="absolute -top-7 end-0 flex items-center gap-2 text-muted-foreground text-xs">
            <Spinner size="sm" />
            <span className="sr-only">{t("updating")}</span>
          </span>
        ) : null}
        {list.rows.length === 0 ? (
          <Empty className="rounded-3xl bg-surface-secondary">
            <EmptyHeader>
              <EmptyTitle>{t("pageEmptyTitle")}</EmptyTitle>
              <EmptyDescription>{t("pageEmptyDescription")}</EmptyDescription>
            </EmptyHeader>
          </Empty>
        ) : (
          <Table aria-label={t("tableLabel")} aria-rowcount={list.total + 1}>
            <TableHeader>
              <TableRow>
                <TableHead className="sticky start-0 z-10 w-56 min-w-56 bg-surface-secondary sm:w-auto sm:min-w-72">
                  {t("columns.chat")}
                </TableHead>
                <TableHead>{t("columns.lastMessage")}</TableHead>
                <TableHead>{t("columns.started")}</TableHead>
                <TableHead className={NUMERIC}>
                  {t("columns.messages")}
                </TableHead>
                <TableHead>{t("columns.model")}</TableHead>
                <TableHead>
                  <span className="sr-only">{tRuns("title")}</span>
                </TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {list.rows.map((row, index) => (
                <TableRow
                  key={row.id}
                  aria-rowindex={(list.page - 1) * list.pageSize + index + 2}
                  onClick={(event) => openRow(event, row.id)}
                  className="group/row cursor-pointer"
                  data-testid="admin-chat-row"
                >
                  <TableCell className="sticky start-0 z-10 w-56 min-w-56 max-w-56 py-2.5 sm:w-auto sm:max-w-md group-hover/row:bg-[color-mix(in_oklab,var(--surface),var(--surface-secondary)_40%)]">
                    <ChatTitleCell userId={userId} row={row} />
                  </TableCell>
                  <TableCell className="whitespace-nowrap">
                    <time
                      dateTime={new Date(row.lastMessageAt).toISOString()}
                      title={format.dateTime(row.lastMessageAt)}
                    >
                      {format.relative(row.lastMessageAt, now)}
                    </time>
                  </TableCell>
                  <TableCell className="whitespace-nowrap tabular-nums">
                    <time
                      dateTime={new Date(row.createdAt).toISOString()}
                      title={format.dateTime(row.createdAt)}
                    >
                      {format.date(row.createdAt)}
                    </time>
                  </TableCell>
                  <TableCell className={NUMERIC}>
                    {format.count(row.messageCount)}
                  </TableCell>
                  <TableCell className="whitespace-nowrap" title={row.modelId}>
                    {modelName(row.modelId)}
                  </TableCell>
                  <TableCell className="w-0 py-1.5 text-end">
                    <Button
                      variant="ghost"
                      size="icon-sm"
                      aria-label={t("runDetails", {
                        title: row.title ?? t("untitled"),
                      })}
                      title={tRuns("title")}
                      onClick={() =>
                        onRunDetails({ id: row.id, title: row.title })
                      }
                    >
                      <ListTreeIcon />
                    </Button>
                  </TableCell>
                </TableRow>
              ))}
            </TableBody>
          </Table>
        )}
      </div>
      <AdminPagination
        page={list.page}
        pageCount={list.pageCount}
        pageSize={list.pageSize}
        total={list.total}
        noun="chats"
        hrefFor={hrefFor}
        onPage={onPage}
      />
    </div>
  );
}

const LIST_KEYS = ["page"] as const;

/** The list with its page in the URL (`parseAdminChatList`). */
export function AdminUserChatsContainer({
  userId,
  list,
  now,
}: {
  userId: string;
  list: AdminChatListData;
  now: Date | number;
}) {
  const { pending, hrefWith, navigate } = useAdminUrl(LIST_KEYS);
  const params = (page: number) =>
    adminChatListToParams({ page } satisfies AdminChatListOptions);
  const [details, setDetails] = useState<{
    chat: RunDetailsChat | null;
    open: boolean;
  }>({ chat: null, open: false });
  return (
    <>
      <AdminUserChats
        userId={userId}
        list={list}
        now={now}
        pending={pending}
        hrefFor={(page) => hrefWith(params(page))}
        onPage={(page) => navigate(params(page))}
        onRunDetails={(chat) => setDetails({ chat, open: true })}
      />
      <AdminRunDetails
        userId={userId}
        chat={details.chat}
        open={details.open}
        onOpenChange={(open) => setDetails({ chat: details.chat, open })}
      />
    </>
  );
}
