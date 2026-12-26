import "server-only";
import { and, eq } from "drizzle-orm";
import { db } from "@/db/client";
import { connectionToolkit } from "@/db/schema/connection";
import { safeRedirectPath } from "@/lib/auth/redirect";
import { getBackend } from "./backend";
import { ensureCatalogue, getToolkit } from "./catalogue";
import { connectionsSource } from "./config";
import { ToolkitNotConnectableError } from "./errors";
import { signLinkOwner } from "./link-owner";
import { connectionsCallbackUrl, getAccountSessionId } from "./sessions";

/*
 * Connect links for the catalogue page: Composio's hosted page where the
 * user signs in to the app (or enters a key). Links expire after ten
 * minutes, so one is minted per click, never stored.
 */

/**
 * A fresh connect link for one toolkit of our catalogue. After the flow
 * Composio redirects to `/connections/callback?toolkit=<slug>` (plus
 * `&return=<path>` for a safe same-origin `returnTo`), appending `status`
 * and `connected_account_id`.
 */
export async function createConnectLink(
  userId: string,
  toolkitSlug: string,
  { returnTo }: { returnTo?: string } = {},
): Promise<{ redirectUrl: string }> {
  await ensureCatalogue();
  const toolkit = await getToolkit(toolkitSlug);
  if (!toolkit) {
    throw new ToolkitNotConnectableError(toolkitSlug, "unknown");
  }
  if (toolkit.authKind === "none") {
    throw new ToolkitNotConnectableError(toolkit.slug, "no-auth");
  }
  if (toolkit.authKind === "unavailable") {
    throw new ToolkitNotConnectableError(toolkit.slug, "no-managed-auth");
  }

  const callback = new URL(connectionsCallbackUrl());
  callback.searchParams.set("toolkit", toolkit.slug);
  callback.searchParams.set("link", signLinkOwner(userId, toolkit.slug));
  const back = returnTo === undefined ? "" : safeRedirectPath(returnTo, "");
  if (back) {
    callback.searchParams.set("return", back);
  }

  const sessionId = await getAccountSessionId(userId);
  try {
    const link = await getBackend().createLink(
      sessionId,
      toolkit.slug,
      callback.href,
    );
    return { redirectUrl: link.redirectUrl };
  } catch (error) {
    if (error instanceof ToolkitNotConnectableError) {
      // Composio knows better than the catalogue: stop offering it (the
      // next daily sync re-reads Composio's own view).
      await db
        .update(connectionToolkit)
        .set({ authKind: error.reason === "no-auth" ? "none" : "unavailable" })
        .where(
          and(
            eq(connectionToolkit.source, connectionsSource()),
            eq(connectionToolkit.slug, toolkit.slug),
          ),
        );
    }
    throw error;
  }
}
