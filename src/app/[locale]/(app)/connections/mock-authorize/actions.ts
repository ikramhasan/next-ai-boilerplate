"use server";

import { z } from "zod";
import { redirectTo } from "@/i18n/navigation";
import { ActionError, type ActionResult, runAction } from "@/lib/auth/action";
import { connectionsMocked } from "@/lib/connections/config";
import { completeMockLink } from "@/lib/connections/mock-backend";

/*
 * The mock provider's "Allow" / "Deny" (COMPOSIO_MOCK=true only): finish
 * the pending link for the session's user and go to the callback URL the
 * mock returns, as the provider's hosted page would.
 */

const schema = z.object({
  token: z.uuid(),
  decision: z.enum(["allow", "deny"]),
});

export async function completeMockAuthorizeAction(
  input: unknown,
): Promise<ActionResult<null>> {
  return runAction(schema, input, async ({ token, decision }, user) => {
    if (!connectionsMocked()) {
      throw new ActionError(404, "connections.errors.unavailable");
    }
    let callback: string;
    try {
      callback = completeMockLink(token, {
        userId: user.id,
        fail: decision === "deny",
      });
    } catch {
      // Used, expired, or another user's link.
      throw new ActionError(400, "connections.errors.linkExpired");
    }
    // Our own callback page (an absolute URL on the app's origin).
    const { searchParams } = new URL(callback);
    redirectTo(`/connections/callback?${searchParams.toString()}`);
  });
}
