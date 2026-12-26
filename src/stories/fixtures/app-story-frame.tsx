"use client";

import type { ReactNode } from "react";
import { AppShell } from "@/components/app-shell/app-shell";
import {
  ConversationList,
  type ConversationListActions,
} from "@/components/app-shell/conversation-list";
import { SidebarCreditMeter } from "@/components/app-shell/credit-meter-container";
import { UserMenu } from "@/components/app-shell/user-menu";
import { ChatAppProvider } from "@/components/chat/chat-app-provider";
import type { ChatListItem } from "@/lib/chat-ui/chat-list";
import type { CreditMeterBalance } from "@/lib/credits/meter-state";
import { FREE_PLAN } from "@/lib/credits/plan";
import {
  CREDIT_BALANCE,
  FIXTURE_NOW,
  FIXTURE_ZONE,
  LIST_ITEMS,
} from "./chat-fixtures";

/*
 * The signed-in app frame for page stories: the real shell (sidebar, header,
 * dialogs) with the conversation list, credit meter and account menu fed
 * from fixtures.
 * Nothing here talks to the server.
 */

const NOOP_ACTIONS: ConversationListActions = {
  onRename: () => undefined,
  onPin: () => undefined,
  onArchive: () => undefined,
  onDelete: () => undefined,
  onShare: () => undefined,
  onExport: () => undefined,
  onRunDetails: () => undefined,
};

const STORY_USER = {
  name: "Ada Lovelace",
  email: "ada@example.com",
  image: null,
};

export function AppStoryFrame({
  children,
  items = LIST_ITEMS,
  activeId = null,
  user = STORY_USER,
  balance = CREDIT_BALANCE,
  unlimited = false,
  mock = false,
}: {
  children: ReactNode;
  items?: readonly ChatListItem[];
  activeId?: string | null;
  user?: { name: string; email: string; image: string | null };
  /** The credit meter's balance (micro-credits). */
  balance?: CreditMeterBalance;
  /** The meter as an admin sees it: metered, not limited. */
  unlimited?: boolean;
  mock?: boolean;
}) {
  return (
    <ChatAppProvider mock={mock} startSync={false}>
      <AppShell
        list={
          <ConversationList
            items={items}
            activeId={activeId}
            now={new Date(FIXTURE_NOW)}
            timeZone={FIXTURE_ZONE}
            hasMore={false}
            actions={NOOP_ACTIONS}
          />
        }
        credits={
          <SidebarCreditMeter
            plan={FREE_PLAN.name}
            balance={balance}
            unlimited={unlimited}
          />
        }
        account={
          <UserMenu
            user={user}
            onSignOut={() => Promise.resolve()}
            onShowArchived={() => undefined}
            onShowShortcuts={() => undefined}
          />
        }
      >
        {children}
      </AppShell>
    </ChatAppProvider>
  );
}
