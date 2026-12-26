import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { getTranslations } from "next-intl/server";
import { Suspense } from "react";
import {
  type ConnectionCallbackResult,
  ConnectionCallbackSkeleton,
  ConnectionCallbackView,
} from "@/components/connections/connection-callback-view";
import type { AppHref } from "@/i18n/navigation";
import { withRetries } from "@/lib/ai/chat/write-retry";
import { getCurrentUser, requireUser } from "@/lib/auth/session";
import { ownAccounts, removeForeignAccount } from "@/lib/connections/accounts";
import { getToolkit } from "@/lib/connections/catalogue";
import { connectionsEnabled } from "@/lib/connections/config";
import { readLinkOwner } from "@/lib/connections/link-owner";
import { safeReturnPath, toolkitSlugSchema } from "@/lib/connections/requests";
import { log } from "@/lib/log";

export async function generateMetadata(): Promise<Metadata> {
  const t = await getTranslations("metadata");
  return { title: t("connections") };
}

/**
 * Where the provider sends the browser after its sign-in page:
 * `?toolkit=&link=&return=` (ours) plus `status=success|failed` and
 * `connected_account_id` (the provider's). Query parameters prove
 * nothing: success is shown only when that account id is one of the
 * user's own active accounts for that very app; anything else is the
 * failure state. `link` says who asked for it (`link-owner.ts`): opened by
 * anyone else, the connection just made is taken back before anything else,
 * signed out included.
 */
export default function ConnectionCallbackPage(
  props: PageProps<"/[locale]/connections/callback">,
) {
  return (
    <Suspense fallback={<ConnectionCallbackSkeleton />}>
      <Callback {...props} />
    </Suspense>
  );
}

function first(value: string | string[] | undefined): string | undefined {
  return Array.isArray(value) ? value[0] : value;
}

/** Whoever is here must be who asked for the link (`link-owner.ts`). */
async function takeBackIfForeign(
  toolkit: string,
  link: string | undefined,
  accountId: string | undefined,
) {
  const owner = readLinkOwner(link, toolkit);
  if (!(owner && accountId) || (await getCurrentUser())?.id === owner.userId) {
    return;
  }
  try {
    const removed = await withRetries(() =>
      removeForeignAccount(owner, toolkit, accountId),
    );
    if (removed > 0) {
      log.warn("[connections] took back a connection made by someone else");
    }
  } catch (error) {
    log.error("[connections] could not take back a connection", error);
  }
}

/** Whether that account is one of the user's own, active, for that app. */
async function checkConnected(
  userId: string,
  slug: string,
  accountId: string,
): Promise<ConnectionCallbackResult> {
  try {
    const accounts = await ownAccounts(userId, { toolkits: [slug] });
    return accounts.some(
      (account) =>
        account.id === accountId &&
        account.toolkit.slug === slug &&
        account.status === "ACTIVE",
    )
      ? "success"
      : "failed";
  } catch (error) {
    log.error("[connections] callback check failed", error);
    return "unverified";
  }
}

async function Callback({
  searchParams,
}: PageProps<"/[locale]/connections/callback">) {
  const params = await searchParams;
  const query = new URLSearchParams();
  for (const key of [
    "toolkit",
    "link",
    "return",
    "status",
    "connected_account_id",
  ]) {
    const value = first(params[key]);
    if (value !== undefined) {
      query.set(key, value);
    }
  }
  const slug = toolkitSlugSchema.safeParse(first(params.toolkit));
  if (connectionsEnabled() && slug.success) {
    await takeBackIfForeign(
      slug.data,
      first(params.link),
      first(params.connected_account_id),
    );
  }
  const user = await requireUser(`/connections/callback?${query.toString()}`);
  if (!connectionsEnabled()) {
    notFound();
  }

  const toolkit = slug.success ? await getToolkit(slug.data) : null;
  const accountId = first(params.connected_account_id) ?? "";
  // A same-origin path; the proxy answers one that is not a page with 404.
  const returnTo = (safeReturnPath(first(params.return)) ??
    null) as AppHref | null;

  const result =
    toolkit && first(params.status) === "success" && accountId
      ? await checkConnected(user.id, toolkit.slug, accountId)
      : "failed";

  return (
    <ConnectionCallbackView
      result={result}
      toolkit={
        toolkit
          ? { slug: toolkit.slug, name: toolkit.name, logoUrl: toolkit.logoUrl }
          : null
      }
      returnTo={returnTo}
    />
  );
}
