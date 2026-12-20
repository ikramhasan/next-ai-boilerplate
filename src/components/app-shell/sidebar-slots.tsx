import { PlugIcon, ShieldIcon } from "lucide-react";
import { cookies } from "next/headers";
import { getLocale, getTranslations } from "next-intl/server";
import { DropdownMenuItem } from "@/components/ui/dropdown-menu";
import { Link } from "@/i18n/navigation";
import { listChats } from "@/lib/ai/chat/data";
import { getAnnouncementForUser } from "@/lib/announcements/store";
import { requireUser } from "@/lib/auth/session";
import { billingEnabled } from "@/lib/billing/config";
import { isTimeZone } from "@/lib/chat-ui/group-chats";
import { toListItem } from "@/lib/chat-ui/list-store";
import { TIME_ZONE_COOKIE } from "@/lib/chat-ui/preferences";
import { connectionsEnabled } from "@/lib/connections/config";
import { getCreditBalance } from "@/lib/credits/balance";
import { getUserPlan } from "@/lib/credits/user-plan";
import { countNewSharedWithMe } from "@/lib/sharing/viewer";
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
  const [t, tMenu, sharedWithMeNew] = await Promise.all([
    getTranslations("admin.accountMenu"),
    getTranslations("shell.userMenu"),
    countNewSharedWithMe({
      id: user.id,
      email: user.email,
      emailVerified: user.emailVerified,
    }),
  ]);
  const adminLabel = user.isAdmin ? t("link") : "";
  return (
    <UserMenuContainer
      user={{
        name: user.name,
        email: user.email,
        image: user.image,
      }}
      items={
        connectionsEnabled() ? (
          <ConnectionsMenuItem label={tMenu("connections")} />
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

/**
 * The credit meter above the account menu. Only the plan's name and
 * micro-credit numbers cross to the client (never dollars or tokens); an
 * admin is metered but not limited, and the meter says so. Where plans
 * are sold, someone on the Free plan gets a link to them.
 */
export async function SidebarCredits() {
  const user = await requireUser();
  const [balance, plan, t] = await Promise.all([
    getCreditBalance(user.id),
    getUserPlan(user.id),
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
      plans={billingEnabled()}
      // An admin is never limited, so never asked to upgrade.
      upgrade={billingEnabled() && plan.id === "free" && !user.isAdmin}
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
