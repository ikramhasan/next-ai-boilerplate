"use client";

import { useTranslations } from "next-intl";
import { useState } from "react";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import {
  ADMIN_USER_TABS,
  type AdminUserTab,
  parseAdminUserTab,
} from "@/lib/admin/filters";
import { useAdminFormat } from "./use-admin-format";

/*
 * The sections of an account's page. The server renders all of them; the
 * open one is kept in `?tab=` with the History API (shareable, no reload,
 * no refetch), so a link to "their runs" opens on the runs.
 */

export function AdminUserTabs({
  initial,
  counts,
  panels,
}: {
  initial: AdminUserTab;
  /** Shown after a tab's label (runs, admin events). */
  counts?: Partial<Record<AdminUserTab, number>>;
  panels: Record<AdminUserTab, React.ReactNode>;
}) {
  const t = useTranslations("admin.tabs");
  const format = useAdminFormat();
  const [tab, setTab] = useState<AdminUserTab>(initial);
  return (
    <Tabs
      value={tab}
      onValueChange={(value) => {
        const next = parseAdminUserTab(value);
        setTab(next);
        const url = new URL(window.location.href);
        if (next === "usage") {
          url.searchParams.delete("tab");
        } else {
          url.searchParams.set("tab", next);
        }
        window.history.replaceState(window.history.state, "", url);
      }}
      className="gap-4"
    >
      <div className="-mx-4 overflow-x-auto px-4 scrollbar-none sm:mx-0 sm:px-0">
        <TabsList className="w-max! min-w-full sm:w-fit! sm:min-w-0">
          {ADMIN_USER_TABS.map((value) => (
            <TabsTrigger
              key={value}
              value={value}
              className="w-auto flex-1 px-3 sm:flex-none sm:px-4"
            >
              {t(value)}
              {counts?.[value] ? (
                <span className="text-muted-foreground text-xs tabular-nums">
                  {format.count(counts[value] ?? 0)}
                </span>
              ) : null}
            </TabsTrigger>
          ))}
        </TabsList>
      </div>
      {ADMIN_USER_TABS.map((value) => (
        <TabsContent
          key={value}
          value={value}
          className="p-0"
          keepMounted={false}
        >
          {panels[value]}
        </TabsContent>
      ))}
    </Tabs>
  );
}
