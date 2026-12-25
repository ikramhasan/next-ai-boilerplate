"use client";

import { cn } from "cn";
import { ChevronRightIcon, PlusIcon } from "lucide-react";
import { useTranslations } from "next-intl";
import { useState } from "react";
import { ConnectionLogo } from "@/components/connections/connection-logo";
import { Button } from "@/components/ui/button";
import { Link } from "@/i18n/navigation";
import type { McpServerSummary } from "@/lib/mcp/types";
import { ServerDialog, type ServerDraft } from "./server-fields";

/*
 * The user's own servers on the connections page: a row each, leading to
 * the server's page, and "Add server". A row says something about its state
 * only when it needs the user.
 */

function ServerRow({ server }: { server: McpServerSummary }) {
  const t = useTranslations("connections.servers");
  let state = server.enabled ? null : t("off");
  if (server.enabled && server.status !== "ready") {
    state = t(`status.${server.status}`);
  }
  return (
    <li data-slot="mcp-server" data-status={server.status}>
      <Link
        href={`/connections/servers/${server.id}`}
        className="flex min-h-15 min-w-0 items-center gap-3 px-4 py-2.5 outline-none transition-colors duration-150 hover:bg-default/50 focus-visible:focus-ring"
      >
        <ConnectionLogo name={server.name} logoUrl={null} size="sm" />
        <span className="flex min-w-0 flex-1 flex-col">
          <span className="truncate text-sm font-medium text-foreground">
            {server.name}
          </span>
          <span
            dir="ltr"
            className="truncate text-start text-xs text-muted-foreground"
          >
            {server.host}
          </span>
        </span>
        {state ? (
          <span
            className={cn(
              "shrink-0 text-xs",
              server.enabled
                ? "text-warning-soft-foreground"
                : "text-muted-foreground",
            )}
          >
            {state}
          </span>
        ) : null}
        <ChevronRightIcon
          aria-hidden
          className="size-4 shrink-0 text-muted-foreground rtl:-scale-x-100"
        />
      </Link>
    </li>
  );
}

export function ServerList({
  servers,
  redirectUrl,
  expired = false,
  onAdd,
}: {
  servers: readonly McpServerSummary[];
  redirectUrl: string;
  /** The user came back from a sign-in that is no longer known. */
  expired?: boolean;
  onAdd: (draft: ServerDraft) => Promise<string | null>;
}) {
  const t = useTranslations("connections.servers");
  const [adding, setAdding] = useState(false);
  return (
    <section
      aria-labelledby="mcp-servers-title"
      className="flex flex-col gap-3"
    >
      <div className="flex min-h-9 items-center justify-between gap-3">
        <h2
          id="mcp-servers-title"
          className="text-base font-semibold text-foreground"
        >
          {t("title")}
        </h2>
        <Button size="sm" variant="tertiary" onClick={() => setAdding(true)}>
          <PlusIcon aria-hidden />
          {t("add")}
        </Button>
      </div>
      {expired ? (
        <p role="status" className="text-sm text-warning-soft-foreground">
          {t("expired")}
        </p>
      ) : null}
      {servers.length === 0 ? (
        <p className="text-sm text-muted-foreground">{t("empty")}</p>
      ) : (
        <ul className="flex flex-col divide-y divide-separator overflow-hidden rounded-3xl bg-surface shadow-surface">
          {servers.map((server) => (
            <ServerRow key={server.id} server={server} />
          ))}
        </ul>
      )}
      <ServerDialog
        open={adding}
        onOpenChange={setAdding}
        redirectUrl={redirectUrl}
        onSubmit={onAdd}
      />
    </section>
  );
}
