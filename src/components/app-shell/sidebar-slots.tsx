import { ChartColumnIcon, ShieldIcon } from "lucide-react";
import { cookies } from "next/headers";
import Link from "next/link";
import { DropdownMenuItem } from "@/components/ui/dropdown-menu";
import { listChats } from "@/lib/ai/chat/data";
import { requireUser } from "@/lib/auth/session";
import { isTimeZone } from "@/lib/chat-ui/group-chats";
import { toListItem } from "@/lib/chat-ui/list-store";
import { TIME_ZONE_COOKIE } from "@/lib/chat-ui/preferences";
import { getCreditBalance } from "@/lib/credits/balance";
import { getUserPlan } from "@/lib/credits/plan";
import { ConversationListContainer } from "./conversation-list-container";
import { CreditMeterContainer } from "./credit-meter-container";
import { UserMenuContainer } from "./user-menu-container";

/*
 * The sidebar's request-time pieces, each behind its own <Suspense> in the
 * app layout (the layout itself never waits for the session).
 */

export async function SidebarConversations() {
  const user = await requireUser();
  const [page, jar] = await Promise.all([
    listChats(user.id, { limit: 30 }),
    cookies(),
  ]);
  const zone = decodeURIComponent(jar.get(TIME_ZONE_COOKIE)?.value ?? "");
  return (
    <ConversationListContainer
      initial={{
        items: page.items.map(toListItem),
        nextCursor: page.nextCursor,
      }}
      timeZone={isTimeZone(zone) ? zone : "UTC"}
      serverNow={Date.now()}
    />
  );
}

export async function SidebarAccount() {
  const user = await requireUser();
  return (
    <UserMenuContainer
      user={{
        name: user.name,
        email: user.email,
        image: user.image,
      }}
      adminItems={user.isAdmin ? <AdminMenuItems /> : null}
    />
  );
}

/**
 * The credit meter above the account menu. Only the plan's name and
 * micro-credit numbers cross to the client (never dollars or tokens); an
 * admin is metered but not limited, and the meter says so.
 */
export async function SidebarCredits() {
  const user = await requireUser();
  const [balance, plan] = await Promise.all([
    getCreditBalance(user.id),
    getUserPlan(user.id),
  ]);
  return (
    <CreditMeterContainer
      plan={plan.name}
      initial={{
        grantedMicros: balance.grantedMicros,
        usedMicros: balance.usedMicros,
        remainingMicros: balance.remainingMicros,
      }}
      unlimited={user.isAdmin}
    />
  );
}

/**
 * The account menu's admin entries, built here on the server and only for
 * an admin. No client module holds them, so neither their labels nor their
 * links are in anyone else's page or JavaScript (a client component would
 * be preloaded with this layout for everyone). The pages check again.
 */
function AdminMenuItems() {
  return (
    <>
      <DropdownMenuItem render={<Link href="/admin" />}>
        <ShieldIcon />
        Admin
      </DropdownMenuItem>
      <DropdownMenuItem render={<Link href="/admin/usage" />}>
        <ChartColumnIcon />
        Usage
      </DropdownMenuItem>
    </>
  );
}
