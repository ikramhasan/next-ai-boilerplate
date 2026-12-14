"use client";

import type { ReactNode } from "react";
import { AppShell } from "@/components/app-shell/app-shell";
import {
  ConversationList,
  type ConversationListActions,
} from "@/components/app-shell/conversation-list";
import { UserMenu } from "@/components/app-shell/user-menu";
import { ChatAppProvider } from "@/components/chat/chat-app-provider";
import type { ChatListItem } from "@/lib/chat-ui/list-store";
import { FIXTURE_NOW, FIXTURE_ZONE, LIST_ITEMS } from "./chat-fixtures";

/*
 * The signed-in app frame for page stories: the real shell (sidebar, header,
 * dialogs) with the conversation list and account menu fed from fixtures.
 * Nothing here talks to the server.
 */

const NOOP_ACTIONS: ConversationListActions = {
  onRename: () => undefined,
  onPin: () => undefined,
  onArchive: () => undefined,
  onDelete: () => undefined,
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
  mock = false,
}: {
  children: ReactNode;
  items?: readonly ChatListItem[];
  activeId?: string | null;
  user?: { name: string; email: string; image: string | null };
  mock?: boolean;
}) {
  return (
    <ChatAppProvider mock={mock}>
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
