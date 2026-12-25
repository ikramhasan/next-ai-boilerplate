import { GiftIcon, PlugIcon, ShieldIcon } from "lucide-react";
import { cookies } from "next/headers";
import { getLocale, getTranslations } from "next-intl/server";
import {
  AdminMessagesSink,
  SessionFactsSink,
} from "@/components/chat/sync-sinks";
import { DropdownMenuItem } from "@/components/ui/dropdown-menu";
import { adminClientMessages } from "@/i18n/messages";
import { Link } from "@/i18n/navigation";
import { getAnnouncementForUser } from "@/lib/announcements/store";
import { requireUser } from "@/lib/auth/session";
import { LIST_PAGE_SIZE } from "@/lib/chat-ui/chat-list";
import { isTimeZone } from "@/lib/chat-ui/group-chats";
import { TIME_ZONE_COOKIE } from "@/lib/chat-ui/preferences";
import { connectionsEnabled } from "@/lib/connections/config";
import { getToolPermissionMode } from "@/lib/connections/permission";
import { getCreditBalance } from "@/lib/credits/balance";
import { getUserPlan } from "@/lib/credits/user-plan";
import { isDictationEnabled } from "@/lib/dictation/config";
import { mcpServersEnabled } from "@/lib/mcp/config";
import { referralsEnabled } from "@/lib/referrals/store";
import { countNewSharedWithMe } from "@/lib/sharing/viewer";
import { listSeedChats } from "@/lib/sync/server/feed";
import { AnnouncementBanner } from "./announcement-banner";
import { ConversationListContainer } from "./conversation-list-container";
import { CreditMeterContainer } from "./credit-meter-container";
import { LocaleSync } from "./locale-sync";
import { getUserLocale } from "./user-locale";
import { UserMenuContainer } from "./user-menu-container";

/*
 * The sidebar's request-time pieces, each behind its own <Suspense> in the
 * app layout (the layout itself never waits for the session).
 */

/**
 * The conversation list's first page, rendered here so it is in the HTML
 * before any script runs, grouped by day in the user's time zone (the
 * `tz` cookie) as the browser will. The rows carry their versions and
 * seed this tab's replica, which renders the list from then on. An admin's
 * rows also offer the chat's run details, worded here: nobody else's page
 * holds the entry's text.
 */
export async function SidebarConversations() {
  const user = await requireUser();
  const [chats, jar, t] = await Promise.all([
    listSeedChats(user.id, LIST_PAGE_SIZE),
    cookies(),
    getTranslations("usage.runInspector"),
  ]);
  const zone = decodeURIComponent(jar.get(TIME_ZONE_COOKIE)?.value ?? "");
  return (
    <ConversationListContainer
      initial={chats}
      timeZone={isTimeZone(zone) ? zone : "UTC"}
      serverNow={Date.now()}
      runDetailsLabel={user.isAdmin ? t("title") : undefined}
    />
  );
}

/**
 * What the chat screen needs to know about the session, once per hard
 * load (`SessionFactsStore`). Admin text comes with it for admins only:
 * it is not in the messages every browser gets.
 */
export async function SessionFactsSlot() {
  const user = await requireUser();
  const [permissionMode, locale] = await Promise.all([
    getToolPermissionMode(user.id),
    getLocale(),
  ]);
  return (
    <>
      <SessionFactsSink
        facts={{
          userId: user.id,
          firstName: user.name.trim().split(/\s+/)[0] ?? "",
          isAdmin: user.isAdmin,
          // Read per request, after the session: never in the static shell.
          dictation: isDictationEnabled(),
          permissionMode,
        }}
      />
      {user.isAdmin ? (
        <AdminMessagesSink messages={adminClientMessages(locale)} />
      ) : null}
    </>
  );
}

/**
 * `LocaleSync`: the language saved on the account wins over this browser's,
 * so a choice made on another device follows. Outside the sidebar, which
 * on a phone is a drawer that mounts only when opened.
 */
export async function AccountLocaleSync() {
  const user = await requireUser();
  const savedLocale = await getUserLocale(user.id);
  return savedLocale ? <LocaleSync saved={savedLocale} /> : null;
}

/** The account menu. */
export async function SidebarAccount() {
  const user = await requireUser();
  // Admin text, rendered on the server for admins only: it is not in the
  // messages every browser gets.
  const [t, tMenu, referrals, sharedWithMeNew] = await Promise.all([
    getTranslations("admin.accountMenu"),
    getTranslations("shell.userMenu"),
    referralsEnabled(),
    countNewSharedWithMe({
      id: user.id,
      email: user.email,
      emailVerified: user.emailVerified,
    }),
  ]);
  const connections = connectionsEnabled() || mcpServersEnabled();
  const adminLabel = user.isAdmin ? t("link") : "";
  return (
    <UserMenuContainer
      user={{
        name: user.name,
        email: user.email,
        image: user.image,
      }}
      items={
        connections || referrals ? (
          <>
            {connections ? (
              <ConnectionsMenuItem label={tMenu("connections")} />
            ) : null}
            {referrals ? (
              <ReferralsMenuItem label={tMenu("referrals")} />
            ) : null}
          </>
        ) : null
      }
      adminItems={user.isAdmin ? <AdminMenuItems label={adminLabel} /> : null}
      sharedWithMeNew={sharedWithMeNew}
    />
  );
}

/** The account menu's Connections entry (rendered only when enabled). */
function ConnectionsMenuItem({ label }: { label: string }) {
  return (
    <DropdownMenuItem render={<Link href="/connections" />}>
      <PlugIcon />
      {label}
    </DropdownMenuItem>
  );
}

/** The account menu's Invite friends entry (rendered only when on). */
function ReferralsMenuItem({ label }: { label: string }) {
  return (
    <DropdownMenuItem render={<Link href="/referrals" />}>
      <GiftIcon />
      {label}
    </DropdownMenuItem>
  );
}

/**
 * The credit meter above the account menu. Only the plan's name and
 * micro-credit numbers cross to the client (never dollars or tokens); an
 * admin is metered but not limited, and the meter says so. Where plans
 * are sold, someone on the Free plan gets a link to them, and a
 * subscriber running low a link to the credit packs.
 */
export async function SidebarCredits() {
  const user = await requireUser();
  const [balance, { plan, offer }, t] = await Promise.all([
    getCreditBalance(user.id),
    getUserPlan(user.id, { isAdmin: user.isAdmin }),
    getTranslations("shell.creditMeter"),
  ]);
  // A plan the messages know is named in the page's language.
  const planKey = `plans.${plan.id}`;
  return (
    <CreditMeterContainer
      plan={
        t.has(planKey as "plans.free") ? t(planKey as "plans.free") : plan.name
      }
      initial={{
        grantedMicros: balance.grantedMicros,
        usedMicros: balance.usedMicros,
        remainingMicros: balance.remainingMicros,
      }}
      unlimited={user.isAdmin}
      offer={offer}
    />
  );
}

/**
 * The account menu's admin entries, built here on the server and only for
 * an admin. No client module holds them, so neither their labels nor their
 * links are in anyone else's page or JavaScript (a client component would
 * be preloaded with this layout for everyone). The pages check again.
 */
function AdminMenuItems({ label }: { label: string }) {
  return (
    <DropdownMenuItem render={<Link href="/admin" />}>
      <ShieldIcon />
      {label}
    </DropdownMenuItem>
  );
}

/** The live announcement this user has not closed, for every page's header. */
export async function AppAnnouncement() {
  const user = await requireUser();
  const announcement = await getAnnouncementForUser(user.id, await getLocale());
  return announcement ? (
    <AnnouncementBanner announcement={announcement} />
  ) : null;
}
