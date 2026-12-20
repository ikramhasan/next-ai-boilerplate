import { Suspense } from "react";
import { AppShell } from "@/components/app-shell/app-shell";
import { ConversationListSkeleton } from "@/components/app-shell/conversation-list";
import { ConversationListContainer } from "@/components/app-shell/conversation-list-container";
import { CreditMeterSlotSkeleton } from "@/components/app-shell/credit-meter-container";
import {
  AccountLocaleSync,
  AppAnnouncement,
  SessionFactsSlot,
  SidebarAccount,
  SidebarCredits,
  SidebarListSeed,
} from "@/components/app-shell/sidebar-slots";
import { UserMenuSkeleton } from "@/components/app-shell/user-menu";
import { ChatAppProvider } from "@/components/chat/chat-app-provider";
import { env } from "@/env";

/*
 * THE PATTERN TO COPY for signed-in layouts with Cache Components.
 *
 * The signed-in app's frame (chat, usage, settings). Reading the session is
 * request-time data, so the layout never awaits it: the frame (sidebar,
 * header, composer chrome) prerenders into the static shell, and only the
 * user's pieces (the account menu, the credit meter) wait for the request,
 * each behind its own <Suspense> with a skeleton of the same size. The
 * conversation list renders from this browser's local replica (a skeleton
 * until it has rows); the server only seeds it (`SidebarListSeed`), with the
 * session facts the chat screen reads (`SessionFactsSlot`). `{children}` is
 * not held behind the session either; each page reads the user inside its
 * own <Suspense>. `requireUser()` is cached per request, so all of them
 * share one lookup. A layout check is never the only check: every page,
 * action and route verifies the user itself.
 */
export default function AppLayout({ children }: LayoutProps<"/[locale]">) {
  return (
    <ChatAppProvider mock={env.AI_MOCK}>
      <AppShell
        list={
          // Suspense: the active row reads the pathname.
          <Suspense fallback={<ConversationListSkeleton />}>
            <ConversationListContainer />
          </Suspense>
        }
        credits={
          <Suspense fallback={<CreditMeterSlotSkeleton />}>
            <SidebarCredits />
          </Suspense>
        }
        account={
          <Suspense fallback={<UserMenuSkeleton />}>
            <SidebarAccount />
          </Suspense>
        }
        announcement={
          <Suspense fallback={null}>
            <AppAnnouncement />
          </Suspense>
        }
      >
        {children}
      </AppShell>
      <Suspense fallback={null}>
        <AccountLocaleSync />
      </Suspense>
      <Suspense fallback={null}>
        <SessionFactsSlot />
      </Suspense>
      <Suspense fallback={null}>
        <SidebarListSeed />
      </Suspense>
    </ChatAppProvider>
  );
}
