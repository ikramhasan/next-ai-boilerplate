"use client";

import { useTranslations } from "next-intl";
import { useEffect, useEffectEvent } from "react";
import { toast } from "@/components/ui/toast";
import { disconnectToolkitAction } from "@/lib/connections/actions";
import {
  announceConnectionChange,
  listenForConnectionChanges,
} from "@/lib/connections/broadcast";
import type { ConnectionsListState } from "@/lib/connections/filters";
import type { ConnectNotice } from "@/lib/connections/requests";
import {
  ConnectionsCatalogue,
  type ConnectionsList,
} from "./connections-catalogue";
import { useConnectionsUrl } from "./use-connections-url";

/**
 * The catalogue wired to the URL, the disconnect action and the other
 * tabs: a connection made or removed elsewhere (the callback tab a chat
 * opened, another catalogue tab) refreshes this list.
 */
export function ConnectionsCatalogueContainer({
  state,
  list,
  notice,
}: {
  state: ConnectionsListState;
  list: ConnectionsList | null;
  notice: { kind: ConnectNotice; name: string | null } | null;
}) {
  const t = useTranslations("connections.card");
  const { pending, hrefFor, navigate, refresh } = useConnectionsUrl();

  const onChange = useEffectEvent(() => refresh());
  useEffect(() => listenForConnectionChanges(() => onChange()), []);

  return (
    <ConnectionsCatalogue
      state={state}
      list={list}
      pending={pending}
      notice={notice}
      hrefFor={hrefFor}
      onNavigate={navigate}
      onRetry={refresh}
      onDisconnect={async (item) => {
        try {
          const result = await disconnectToolkitAction({ toolkit: item.slug });
          if (!result.ok) {
            toast.add({
              title: t("disconnectFailed", { name: item.name }),
              description: result.error,
              type: "error",
            });
            return false;
          }
        } catch {
          toast.add({
            title: t("disconnectFailed", { name: item.name }),
            description: t("offline"),
            type: "error",
          });
          return false;
        }
        toast.add({
          title: t("disconnected", { name: item.name }),
          type: "success",
        });
        announceConnectionChange({
          toolkit: item.slug,
          status: "disconnected",
        });
        refresh();
        return true;
      }}
    />
  );
}
