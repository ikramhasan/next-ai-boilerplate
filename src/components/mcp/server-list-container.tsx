"use client";

import { useAppRouter } from "@/i18n/use-app-router";
import { addServerAction } from "@/lib/mcp/actions";
import type { McpServerSummary } from "@/lib/mcp/types";
import { ServerList } from "./server-list";

/** The list wired to the server: a new server opens its own page. */
export function ServerListContainer(props: {
  servers: McpServerSummary[];
  redirectUrl: string;
  expired: boolean;
}) {
  const router = useAppRouter();
  return (
    <ServerList
      {...props}
      onAdd={async (draft) => {
        const result = await addServerAction(draft);
        if (!result.ok) {
          return result.error;
        }
        router.push(`/connections/servers/${result.data.id}`);
        return null;
      }}
    />
  );
}
