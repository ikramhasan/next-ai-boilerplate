import { ChartColumnIcon, ShieldIcon } from "lucide-react";
import { cookies } from "next/headers";
import Link from "next/link";
import { DropdownMenuItem } from "@/components/ui/dropdown-menu";
import { listChats } from "@/lib/ai/chat/data";
import { requireUser } from "@/lib/auth/session";
import { isTimeZone } from "@/lib/chat-ui/group-chats";
import { toListItem } from "@/lib/chat-ui/list-store";
import { TIME_ZONE_COOKIE } from "@/lib/chat-ui/preferences";
import { ConversationListContainer } from "./conversation-list-container";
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
