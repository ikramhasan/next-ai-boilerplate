import type { Metadata } from "next";
import { cookies } from "next/headers";
import { getTranslations } from "next-intl/server";
import { Suspense } from "react";
import { SettingsPageSkeleton } from "@/components/settings/settings-page-skeleton";
import { UsageView } from "@/components/settings/usage-view";
import { requireUser } from "@/lib/auth/session";
import { isTimeZone } from "@/lib/chat-ui/group-chats";
import { TIME_ZONE_COOKIE } from "@/lib/chat-ui/preferences";
import { getCreditUsage } from "@/lib/credits/usage";
import { giftsExist } from "@/lib/gifts/store";
import { RedeemForm } from "./redeem-form";

export async function generateMetadata(): Promise<Metadata> {
  const t = await getTranslations("settings.creditUsage");
  return { title: t("title") };
}

/**
 * The user's own credit usage: read per request for the session's user,
 * never cached. Days are the user's calendar days (the `tz` cookie, as in
 * the sidebar's groups), else UTC.
 */
export default function UsagePage() {
  return (
    <Suspense fallback={<SettingsPageSkeleton sections={2} />}>
      <Usage />
    </Suspense>
  );
}

async function Usage() {
  const user = await requireUser("/settings/usage");
  const zone = safeDecode((await cookies()).get(TIME_ZONE_COOKIE)?.value);
  const [usage, gifts] = await Promise.all([
    getCreditUsage(user.id, databaseZone(zone)),
    giftsExist(),
  ]);
  return (
    <>
      <UsageView usage={usage} />
      {gifts ? <RedeemForm /> : null}
    </>
  );
}

/**
 * The zone in its canonical IANA name, which Postgres knows too. An offset
 * ("+05:30", which `Intl` accepts) is refused: Postgres reads offsets with
 * the POSIX sign, the opposite way.
 */
function databaseZone(zone: string | undefined): string {
  if (!isTimeZone(zone)) {
    return "UTC";
  }
  const canonical = new Intl.DateTimeFormat("en", {
    timeZone: zone,
  }).resolvedOptions().timeZone;
  return /^[A-Za-z][A-Za-z0-9_+-]*(\/[A-Za-z0-9_+-]+)*$/.test(canonical)
    ? canonical
    : "UTC";
}

function safeDecode(value: string | undefined): string | undefined {
  try {
    return value === undefined ? undefined : decodeURIComponent(value);
  } catch {
    return undefined;
  }
}
