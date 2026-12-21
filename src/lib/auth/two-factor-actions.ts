"use server";

import { z } from "zod";
import { type ActionResult, runAction } from "@/lib/auth/action";
import { getAuth } from "@/lib/auth/auth";
import { authRequestHeaders, type SessionUser } from "@/lib/auth/session";
import {
  provePassword,
  proveSecondFactor,
  refusedAs,
} from "@/lib/auth/step-up";

/*
 * Turning two-factor off and making new backup codes. Better Auth asks only
 * for the password, so with its endpoints someone holding the session and
 * the password could switch the second factor off, or mint backup codes,
 * and then pass every check that asks for it (the email change). Here both
 * also take a code from the authenticator or a backup code. The endpoints
 * are not served over HTTP (`route.ts` allowlist, `security-plugin.ts`).
 */

const schema = z.object({
  password: z.string().max(256),
  code: z.string().max(64),
});

/** Password first: a backup code is not spent on a wrong password. */
async function prove(
  user: SessionUser,
  input: z.infer<typeof schema>,
  headers: Headers,
) {
  await provePassword(input.password, headers);
  await proveSecondFactor(user, input.code, headers);
}

const RATE_LIMIT = { name: "two-factor-manage", window: 60 * 60, max: 10 };

export async function disableTwoFactorAction(
  input: unknown,
): Promise<ActionResult> {
  return runAction(
    schema,
    input,
    async (data, user) => {
      const headers = await authRequestHeaders();
      await prove(user, data, headers);
      await refusedAs("settings.errors.wrongPassword", () =>
        getAuth().api.disableTwoFactor({
          body: { password: data.password },
          headers,
        }),
      );
      return null;
    },
    { rateLimit: RATE_LIMIT },
  );
}

export async function regenerateBackupCodesAction(
  input: unknown,
): Promise<ActionResult<{ backupCodes: string[] }>> {
  return runAction(
    schema,
    input,
    async (data, user) => {
      const headers = await authRequestHeaders();
      await prove(user, data, headers);
      let backupCodes: string[] = [];
      await refusedAs("settings.errors.wrongPassword", async () => {
        const result = await getAuth().api.generateBackupCodes({
          body: { password: data.password },
          headers,
        });
        backupCodes = result.backupCodes;
      });
      return { backupCodes };
    },
    { rateLimit: RATE_LIMIT },
  );
}
