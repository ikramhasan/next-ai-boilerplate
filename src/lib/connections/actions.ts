"use server";

import { z } from "zod";
import { ActionError, type ActionResult, runAction } from "@/lib/auth/action";
import { disconnectToolkit } from "./accounts";
import { connectionsEnabled } from "./config";
import { setToolPermissionMode } from "./permission";
import { toolkitSlugSchema } from "./requests";
import { TOOL_PERMISSION_MODES, type ToolPermissionMode } from "./types";

/*
 * Server actions of the connections pages and the settings page. Each one
 * re-checks the session and the origin (`runAction`), validates its input
 * with zod and acts only for the session's user: the client names a
 * toolkit, never an account id.
 */

const permissionSchema = z.object({
  // Not a value anyone can type: an invalid one gets the generic form error.
  mode: z.enum(TOOL_PERMISSION_MODES),
});

/**
 * Whether the assistant asks before acting in connected apps (`ask`, the
 * default) or acts without asking (`bypass`). Saved for every chat; a
 * turn already running keeps the mode it started with.
 */
export async function setToolPermissionModeAction(
  input: unknown,
): Promise<ActionResult<{ mode: ToolPermissionMode }>> {
  return runAction(
    permissionSchema,
    input,
    async ({ mode }, user) => {
      await setToolPermissionMode(user.id, mode);
      return { mode };
    },
    { rateLimit: { name: "tool-permission", window: 60, max: 30 } },
  );
}

const disconnectSchema = z.object({ toolkit: toolkitSlugSchema });

/**
 * Remove every account the user has for the toolkit. `removed` is 0 when
 * there was nothing left to remove (another tab got there first).
 */
export async function disconnectToolkitAction(
  input: unknown,
): Promise<ActionResult<{ removed: number }>> {
  return runAction(
    disconnectSchema,
    input,
    async ({ toolkit }, user) => {
      if (!connectionsEnabled()) {
        throw new ActionError(404, "connections.errors.unavailable");
      }
      // An upstream failure is logged and answered with the generic 500.
      return { removed: await disconnectToolkit(user.id, toolkit) };
    },
    { rateLimit: { name: "connections-disconnect", window: 60, max: 30 } },
  );
}
