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
import { requireUser } from "@/lib/auth/session";
import { ownAccounts } from "@/lib/connections/accounts";
import { getToolkit } from "@/lib/connections/catalogue";
import { connectionsEnabled } from "@/lib/connections/config";
import { safeReturnPath, toolkitSlugSchema } from "@/lib/connections/requests";
import { log } from "@/lib/log";

export async function generateMetadata(): Promise<Metadata> {
  const t = await getTranslations("metadata");
  return { title: t("connections") };
}

/**
 * Where the provider sends the browser after its sign-in page:
 * `?toolkit=&return=` (ours) plus `status=success|failed` and
 * `connected_account_id` (the provider's). Query parameters prove
 * nothing: success is shown only when that account id is one of the
 * user's own active accounts for that very app; anything else is the
 * failure state.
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

async function Callback({
  searchParams,
}: PageProps<"/[locale]/connections/callback">) {
  const params = await searchParams;
  const query = new URLSearchParams();
  for (const key of ["toolkit", "return", "status", "connected_account_id"]) {
    const value = first(params[key]);
    if (value !== undefined) {
      query.set(key, value);
    }
  }
  const user = await requireUser(`/connections/callback?${query.toString()}`);
  if (!connectionsEnabled()) {
    notFound();
  }

  const slug = toolkitSlugSchema.safeParse(first(params.toolkit));
  const toolkit = slug.success ? await getToolkit(slug.data) : null;
  const accountId = first(params.connected_account_id) ?? "";
  // A same-origin path; the proxy answers one that is not a page with 404.
  const returnTo = (safeReturnPath(first(params.return)) ??
    null) as AppHref | null;

  let result: ConnectionCallbackResult = "failed";
  if (toolkit && first(params.status) === "success" && accountId) {
    try {
      const accounts = await ownAccounts(user.id, {
        toolkits: [toolkit.slug],
      });
      result = accounts.some(
        (account) =>
          account.id === accountId &&
          account.toolkit.slug === toolkit.slug &&
          account.status === "ACTIVE",
      )
        ? "success"
        : "failed";
    } catch (error) {
      log.error("[connections] callback check failed", error);
      result = "unverified";
    }
  }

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
