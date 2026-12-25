import { cn } from "cn";
import { useTranslations } from "next-intl";
import type { ReactNode } from "react";
import { Skeleton } from "@/components/ui/skeleton";
import { Widget, WidgetContent, WidgetHeader } from "@/components/ui/widget";
import { AdminFallback } from "./admin-fallback";

/*
 * Loading states of the admin pages: the same frame, blocks and heights
 * as the loaded page, so nothing moves when the data arrives. Shapes only,
 * no words (a fallback renders before the page's own admin check; see
 * `AdminFallback`, which also keeps them out of everyone else's view).
 */

function Line({ className }: { className: string }) {
  return <Skeleton animation="none" className={cn("rounded-md", className)} />;
}

/** The page frame: header bar, title and description, then the body. */
function PageFrame({
  children,
  actions = false,
  description = true,
  wide = true,
}: {
  children: ReactNode;
  actions?: boolean;
  /** The page has a line under its title. */
  description?: boolean;
  wide?: boolean;
}) {
  const t = useTranslations("admin.skeletons");
  return (
    <AdminFallback>
      <div className="flex min-h-dvh flex-col" aria-busy="true">
        <span className="sr-only" role="status">
          {t("loading")}
        </span>
        <div className="sticky top-0 z-20 flex h-12 shrink-0 items-center gap-2 px-3 pt-[env(safe-area-inset-top)] md:px-5">
          <Line className="size-8 rounded-full md:hidden" />
          <Line className="h-3.5 w-36" />
        </div>
        <Skeleton
          className={cn(
            "mx-auto flex w-full flex-1 flex-col gap-6 bg-transparent px-4 pt-4 pb-12 sm:px-6 sm:pt-8",
            wide ? "max-w-6xl" : "max-w-3xl",
          )}
        >
          <div className="flex flex-col gap-3 sm:flex-row sm:items-end sm:justify-between">
            <div className="flex flex-col gap-2">
              <Line className="my-0.5 h-7 w-44" />
              {description ? (
                <Line className="my-0.5 h-4 w-72 max-w-full" />
              ) : null}
            </div>
            {actions ? <Line className="h-9 w-56 rounded-3xl" /> : null}
          </div>
          {children}
        </Skeleton>
      </div>
    </AdminFallback>
  );
}

function BlockWidget({
  className,
  bodyClassName,
  children,
}: {
  className?: string;
  bodyClassName?: string;
  children?: ReactNode;
}) {
  return (
    <Widget className={className}>
      <WidgetHeader>
        <Line className="h-3.5 w-24" />
      </WidgetHeader>
      <WidgetContent className={bodyClassName}>{children}</WidgetContent>
    </Widget>
  );
}

function StatBlock() {
  return (
    <BlockWidget bodyClassName="flex flex-col gap-2 p-3.5 sm:p-4">
      <Line className="my-1 h-7 w-24 sm:h-8" />
      <Line className="my-0.5 h-3 w-36 max-w-full" />
    </BlockWidget>
  );
}

function ListRows({ count, className }: { count: number; className?: string }) {
  return (
    <div className={cn("flex flex-col", className)}>
      {Array.from({ length: count }, (_, index) => (
        <div
          // biome-ignore lint/suspicious/noArrayIndexKey: static placeholders.
          key={index}
          className="flex items-center gap-3 border-separator-tertiary/50 border-b py-3 first:pt-0 last:border-b-0 last:pb-0"
        >
          <Line className="size-8 shrink-0 rounded-full" />
          <div className="flex flex-1 flex-col gap-1.5">
            <Line className="h-3.5 w-3/5" />
            <Line className="h-3 w-2/5" />
          </div>
        </div>
      ))}
    </div>
  );
}

export function AdminOverviewSkeleton() {
  return (
    <PageFrame>
      <div className="@container">
        <div className="grid grid-cols-2 gap-3 @3xl:grid-cols-3">
          {Array.from({ length: 6 }, (_, index) => (
            // biome-ignore lint/suspicious/noArrayIndexKey: static placeholders.
            <StatBlock key={index} />
          ))}
        </div>
      </div>
      <div className="@container flex flex-col gap-3">
        <div className="flex items-center justify-between gap-4">
          <Line className="h-5 w-32" />
          <Line className="h-9 w-[15.5rem] rounded-3xl md:h-8" />
        </div>
        <div className="grid grid-cols-1 gap-3 @4xl:grid-cols-3">
          <div className="flex flex-col gap-3 @4xl:col-span-2">
            <BlockWidget bodyClassName="flex flex-col gap-3">
              <Line className="h-3 w-40" />
              <Line className="h-56 w-full rounded-lg" />
            </BlockWidget>
            <BlockWidget>
              <ListRows count={5} />
            </BlockWidget>
          </div>
          <div className="flex flex-col gap-3">
            <BlockWidget bodyClassName="flex flex-col gap-4">
              {Array.from({ length: 5 }, (_, index) => (
                // biome-ignore lint/suspicious/noArrayIndexKey: static placeholders.
                <div key={index} className="flex flex-col gap-1.5">
                  <Line className="h-3.5 w-full" />
                  <Line className="h-1 w-full" />
                </div>
              ))}
            </BlockWidget>
            <BlockWidget bodyClassName="h-[4.5rem]" />
          </div>
        </div>
      </div>
      <BlockWidget>
        <ListRows count={4} />
      </BlockWidget>
    </PageFrame>
  );
}

/** The users table's toolbar and rows (also the usage page's list). */
export function AdminTableSkeleton({ rows = 8 }: { rows?: number }) {
  return (
    <div className="flex flex-col gap-3">
      <div className="flex flex-wrap items-center gap-2">
        <Line className="h-9 w-full rounded-xl sm:w-72" />
        <Line className="h-9 w-24 rounded-3xl" />
        <Line className="ms-auto h-4 w-20" />
      </div>
      <div className="flex flex-col gap-1 rounded-[min(32px,calc(var(--radius)*2.5))] bg-surface-secondary px-1 pb-1">
        <div className="flex h-10 items-center px-3">
          <Line className="h-3 w-full" />
        </div>
        <div className="flex flex-col rounded-2xl bg-surface">
          {Array.from({ length: rows }, (_, index) => (
            <div
              // biome-ignore lint/suspicious/noArrayIndexKey: static placeholders.
              key={index}
              className="flex h-[61px] items-center gap-3 border-separator-tertiary/50 border-b px-4 last:border-b-0"
            >
              <Line className="size-8 shrink-0 rounded-full" />
              <div className="flex w-48 flex-col gap-1.5">
                <Line className="h-3.5 w-3/4" />
                <Line className="h-3 w-full" />
              </div>
              <Line className="ms-auto h-3.5 w-1/3" />
            </div>
          ))}
        </div>
      </div>
      <div className="flex items-center justify-between">
        <Line className="h-4 w-32" />
        <Line className="h-9 w-48 rounded-3xl" />
      </div>
    </div>
  );
}

export function AdminUsersSkeleton() {
  return (
    <PageFrame>
      <AdminTableSkeleton />
    </PageFrame>
  );
}

export function AdminUsageSkeleton() {
  return (
    <PageFrame>
      <div className="flex flex-col gap-3">
        <div className="flex items-center justify-between">
          <Line className="h-9 w-[15.5rem] rounded-3xl md:h-8" />
          <Line className="h-3 w-40" />
        </div>
        <div className="grid grid-cols-1 gap-3 lg:grid-cols-3">
          <BlockWidget
            className="lg:col-span-2"
            bodyClassName="flex flex-col gap-5"
          >
            <Line className="h-10 w-40" />
            <Line className="h-12 w-full" />
          </BlockWidget>
          <BlockWidget bodyClassName="flex flex-col gap-4">
            <Line className="h-7 w-32" />
            <Line className="h-2 w-full" />
            <Line className="h-4 w-36" />
          </BlockWidget>
        </div>
        <BlockWidget bodyClassName="flex flex-col gap-3">
          <Line className="h-60 w-full rounded-lg" />
        </BlockWidget>
      </div>
      <div className="flex flex-col gap-3">
        <Line className="h-5 w-24" />
        <AdminTableSkeleton rows={6} />
      </div>
    </PageFrame>
  );
}

export function AdminRevenueSkeleton() {
  return (
    <PageFrame description={false} actions>
      <div className="@container">
        <div className="grid grid-cols-2 gap-3 @4xl:grid-cols-4">
          {Array.from({ length: 8 }, (_, index) => (
            // biome-ignore lint/suspicious/noArrayIndexKey: static placeholders.
            <StatBlock key={index} />
          ))}
        </div>
      </div>
      <BlockWidget bodyClassName="flex flex-col gap-3">
        <Line className="h-60 w-full rounded-lg" />
      </BlockWidget>
      <div className="@container">
        <div className="grid grid-cols-1 gap-3 @4xl:grid-cols-3">
          <BlockWidget className="@4xl:col-span-2">
            <ListRows count={4} />
          </BlockWidget>
          <BlockWidget bodyClassName="flex flex-col gap-4">
            {Array.from({ length: 3 }, (_, index) => (
              // biome-ignore lint/suspicious/noArrayIndexKey: static placeholders.
              <Line key={index} className="h-4 w-full" />
            ))}
          </BlockWidget>
        </div>
      </div>
      <div className="@container">
        <div className="grid grid-cols-1 gap-3 @4xl:grid-cols-3">
          <BlockWidget>
            <ListRows count={5} />
          </BlockWidget>
          <BlockWidget
            className="@4xl:col-span-2"
            bodyClassName="flex flex-col gap-2"
          >
            {Array.from({ length: 5 }, (_, index) => (
              // biome-ignore lint/suspicious/noArrayIndexKey: static placeholders.
              <Line key={index} className="h-7 w-full" />
            ))}
          </BlockWidget>
        </div>
      </div>
    </PageFrame>
  );
}

export function AdminUserSkeleton() {
  return (
    <PageFrame actions>
      <Widget>
        <WidgetContent className="flex flex-col gap-5 sm:flex-row sm:items-center">
          <Line className="size-16 shrink-0 rounded-full" />
          <div className="flex flex-1 flex-col gap-2">
            <Line className="h-5 w-48" />
            <Line className="h-4 w-64 max-w-full" />
            <Line className="h-5 w-40" />
          </div>
        </WidgetContent>
        <div className="grid grid-cols-2 gap-x-4 gap-y-3 px-4 pt-2 pb-4 sm:grid-cols-4">
          {Array.from({ length: 8 }, (_, index) => (
            // biome-ignore lint/suspicious/noArrayIndexKey: static placeholders.
            <div key={index} className="flex flex-col gap-1.5">
              <Line className="h-3 w-16" />
              <Line className="h-4 w-24" />
            </div>
          ))}
        </div>
      </Widget>
      <div className="grid gap-3 sm:grid-cols-2">
        <Line className="h-19 w-full rounded-3xl" />
        <Line className="h-19 w-full rounded-3xl" />
      </div>
      <Line className="h-10 w-full rounded-2xl sm:w-[34rem]" />
      <BlockWidget bodyClassName="flex flex-col gap-3">
        <Line className="h-60 w-full rounded-lg" />
      </BlockWidget>
    </PageFrame>
  );
}

/** A user's chats: the table and its pages (no toolbar). */
export function AdminUserChatsSkeleton() {
  return (
    <PageFrame>
      <div className="flex flex-col gap-3">
        <div className="flex flex-col gap-1 rounded-[min(32px,calc(var(--radius)*2.5))] bg-surface-secondary px-1 pb-1">
          <div className="flex h-10 items-center px-3">
            <Line className="h-3 w-full" />
          </div>
          <div className="flex flex-col rounded-2xl bg-surface">
            {Array.from({ length: 10 }, (_, index) => (
              <div
                // biome-ignore lint/suspicious/noArrayIndexKey: static placeholders.
                key={index}
                className="flex h-[53px] items-center gap-6 border-separator-tertiary/50 border-b px-4 last:border-b-0"
              >
                <Line className="h-3.5 w-56 max-w-[40%]" />
                <Line className="ms-auto h-3.5 w-20" />
                <Line className="h-3.5 w-20 max-sm:hidden" />
                <Line className="h-3.5 w-10 max-sm:hidden" />
              </div>
            ))}
          </div>
        </div>
        <div className="flex items-center justify-between">
          <Line className="h-4 w-32" />
          <Line className="h-9 w-48 rounded-3xl" />
        </div>
      </div>
    </PageFrame>
  );
}

/** One chat: the note, then alternating questions and answers. */
export function AdminChatSkeleton() {
  return (
    <PageFrame>
      <div className="mx-auto flex w-full max-w-[45rem] flex-col gap-6">
        <Line className="h-12 w-full rounded-2xl" />
        {[0, 1, 2].map((turn) => (
          <div key={turn} className="flex flex-col gap-6">
            <Line className="ms-auto h-10 w-2/5 rounded-3xl" />
            <div className="flex flex-col gap-2">
              <Line className="h-4 w-full" />
              <Line className="h-4 w-11/12" />
              <Line className="h-4 w-3/5" />
            </div>
          </div>
        ))}
      </div>
    </PageFrame>
  );
}

export function AdminAuditSkeleton() {
  return (
    <PageFrame>
      <AdminTableSkeleton rows={10} />
    </PageFrame>
  );
}

/** The feedback list: search and toggles, the count, then the rows. */
export function AdminFeedbackSkeleton() {
  return (
    <PageFrame>
      <div className="flex flex-col gap-3">
        <div className="flex flex-col gap-2 sm:flex-row sm:items-center">
          <Line className="h-9 w-full rounded-3xl sm:w-72" />
          <Line className="h-8 w-full rounded-3xl sm:w-60" />
          <Line className="h-8 w-full rounded-3xl sm:w-48" />
        </div>
        <Line className="my-0.5 h-4 w-24" />
        <div className="flex flex-col rounded-3xl bg-surface shadow-surface">
          {Array.from({ length: 8 }, (_, index) => (
            <div
              // biome-ignore lint/suspicious/noArrayIndexKey: static placeholders.
              key={index}
              className="flex flex-col gap-2.5 border-separator-tertiary/50 border-b px-4 py-3.5 last:border-b-0 sm:flex-row sm:gap-5 sm:px-5"
            >
              <div className="flex items-center gap-3 sm:w-64">
                <Line className="size-8 shrink-0 rounded-full" />
                <div className="flex flex-1 flex-col gap-1.5">
                  <Line className="h-3.5 w-28" />
                  <Line className="h-3 w-40" />
                </div>
              </div>
              <div className="flex flex-1 flex-col gap-2">
                <Line className="h-5 w-40" />
                <Line className="h-3.5 w-full" />
                <Line className="h-3.5 w-3/5" />
              </div>
            </div>
          ))}
        </div>
      </div>
    </PageFrame>
  );
}

export function AdminWaitlistSkeleton() {
  return (
    <PageFrame>
      <div className="flex flex-col gap-3">
        <div className="flex flex-col gap-2 sm:flex-row sm:items-center">
          <Line className="h-9 w-full rounded-3xl sm:w-72" />
          <Line className="h-8 w-full rounded-3xl sm:w-64" />
          <Line className="h-8 w-24 rounded-3xl sm:ms-auto" />
        </div>
        <div className="flex min-h-8 items-center px-4 sm:px-5">
          <Line className="size-4 rounded" />
        </div>
        <div className="flex flex-col rounded-3xl bg-surface shadow-surface">
          {Array.from({ length: 8 }, (_, index) => (
            <div
              // biome-ignore lint/suspicious/noArrayIndexKey: static placeholders.
              key={index}
              className="flex min-h-16 items-center gap-3 border-separator-tertiary/50 border-b px-4 py-3 last:border-b-0 sm:px-5"
            >
              <Line className="size-4 shrink-0 rounded" />
              <div className="flex flex-1 flex-col gap-1.5">
                <Line className="h-3.5 w-48" />
                <Line className="h-3 w-20" />
              </div>
              <Line className="h-7 w-16 rounded-xl" />
            </div>
          ))}
        </div>
      </div>
    </PageFrame>
  );
}

export function AdminGiftsSkeleton() {
  return (
    <PageFrame>
      <div className="flex flex-col gap-3">
        <div className="flex flex-col gap-2 sm:flex-row sm:items-center">
          <Line className="h-9 w-full rounded-3xl sm:w-72" />
          <Line className="h-8 w-32 rounded-3xl sm:ms-auto" />
        </div>
        <div className="flex flex-col rounded-3xl bg-surface shadow-surface">
          {Array.from({ length: 6 }, (_, index) => (
            <div
              // biome-ignore lint/suspicious/noArrayIndexKey: static placeholders.
              key={index}
              className="flex min-h-16 items-center gap-3 border-separator-tertiary/50 border-b px-4 py-3 last:border-b-0 sm:px-5"
            >
              <div className="flex flex-1 flex-col gap-1.5">
                <Line className="h-3.5 w-48" />
                <Line className="h-3 w-32" />
              </div>
              <Line className="h-5 w-16 rounded-xl" />
            </div>
          ))}
        </div>
      </div>
    </PageFrame>
  );
}

export function AdminSettingsSkeleton() {
  return (
    <PageFrame wide={false}>
      {[2, 2, 6, 2].map((rows, block) => (
        // biome-ignore lint/suspicious/noArrayIndexKey: static placeholders.
        <div key={block} className="flex flex-col gap-3">
          <Line className="h-5 w-32" />
          <div className="flex flex-col rounded-3xl bg-surface shadow-surface">
            {Array.from({ length: rows }, (_, index) => (
              <div
                // biome-ignore lint/suspicious/noArrayIndexKey: static placeholders.
                key={index}
                className="flex h-[4.5rem] items-center gap-4 border-separator border-b px-5 last:border-b-0"
              >
                <div className="flex flex-1 flex-col gap-1.5">
                  <Line className="h-4 w-40" />
                  <Line className="h-3 w-64 max-w-full" />
                </div>
                <Line className="h-5 w-10 rounded-xl" />
              </div>
            ))}
          </div>
        </div>
      ))}
    </PageFrame>
  );
}

/** Reported links. */
export function AdminReportsSkeleton() {
  return (
    <PageFrame>
      <div className="flex flex-col gap-4">
        <Line className="h-8 w-60 rounded-3xl" />
        <div className="flex flex-col rounded-3xl bg-surface shadow-surface">
          {["a", "b", "c"].map((row) => (
            <div
              key={row}
              className="flex flex-col gap-3 border-separator-tertiary/50 border-b px-4 py-4 last:border-b-0 sm:px-5"
            >
              <div className="flex items-center gap-3">
                <Line className="size-8 shrink-0 rounded-full" />
                <div className="flex flex-1 flex-col gap-1.5">
                  <Line className="h-3.5 w-28" />
                  <Line className="h-3 w-40" />
                </div>
              </div>
              <Line className="h-4 w-56" />
              <Line className="h-8 w-44 rounded-3xl" />
            </div>
          ))}
        </div>
      </div>
    </PageFrame>
  );
}
