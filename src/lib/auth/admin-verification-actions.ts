"use server";

import type {
  AuthenticationResponseJSON,
  PublicKeyCredentialRequestOptionsJSON,
} from "@simplewebauthn/server";
import { z } from "zod";
import {
  ActionError,
  type ActionResult,
  runAdminVerificationAction,
} from "@/lib/auth/action";
import {
  createAdminChallenge,
  stampAdminEnrolment,
  verifyAdminAssertion,
} from "@/lib/auth/admin-verification";
import { recordAuthEvent } from "@/lib/auth/audit";
import { authRequestHeaders } from "@/lib/auth/session";
import { provePassword, proveSecondFactor } from "@/lib/auth/step-up";

/*
 * The admin passkey check (`admin-verification.ts`), as two server actions
 * the admin's browser calls around `navigator.credentials.get()`:
 * `startAdminVerification` for the challenge, `finishAdminVerification`
 * with the answer. `confirmAdminEnrolment` proves the password and the
 * two-factor code before an admin adds their first passkey
 * (`security-plugin.ts` refuses it otherwise). Anyone but an admin gets the
 * ordinary 404 result.
 */

const RATE_WINDOW_SECONDS = 15 * 60;

export async function startAdminVerification(): Promise<
  ActionResult<PublicKeyCredentialRequestOptionsJSON>
> {
  return runAdminVerificationAction(
    z.undefined(),
    undefined,
    async (_, current) => {
      const options = await createAdminChallenge(
        current.user.id,
        current.session.id,
      );
      if (!options) {
        throw new ActionError(400, "admin.verify.noPasskey");
      }
      return options;
    },
    { name: "verify-start", window: RATE_WINDOW_SECONDS, max: 30 },
  );
}

const base64Url = z
  .string()
  .max(4096)
  .regex(/^[A-Za-z0-9_-]*={0,2}$/);

/** The browser's answer, as `@simplewebauthn/browser` sends it. */
const answerSchema = z.object({
  response: z.object({
    id: base64Url.min(1),
    rawId: base64Url.min(1),
    type: z.literal("public-key"),
    authenticatorAttachment: z.enum(["platform", "cross-platform"]).optional(),
    clientExtensionResults: z.record(z.string(), z.unknown()),
    response: z.object({
      clientDataJSON: base64Url.min(1),
      authenticatorData: base64Url.min(1),
      signature: base64Url.min(1),
      userHandle: base64Url.optional(),
    }),
  }),
});

export async function finishAdminVerification(
  input: unknown,
): Promise<ActionResult> {
  return runAdminVerificationAction(
    answerSchema,
    input,
    async ({ response }, current) => {
      const verified = await verifyAdminAssertion(
        current.user.id,
        current.session.id,
        response as AuthenticationResponseJSON,
      );
      await recordAuthEvent({
        type: verified ? "admin_verified" : "admin_verification_failed",
        userId: current.user.id,
        headers: await authRequestHeaders(),
      });
      if (!verified) {
        throw new ActionError(400, "admin.verify.failed");
      }
      return null;
    },
    { name: "verify-finish", window: RATE_WINDOW_SECONDS, max: 10 },
  );
}

const enrolmentSchema = z.object({
  password: z.string().min(1).max(1024),
  code: z.string().max(64),
});

export async function confirmAdminEnrolment(
  input: unknown,
): Promise<ActionResult> {
  return runAdminVerificationAction(
    enrolmentSchema,
    input,
    async ({ password, code }, current) => {
      const headers = await authRequestHeaders();
      await provePassword(password, headers);
      await proveSecondFactor(current.user, code, headers);
      await stampAdminEnrolment(current.user.id, current.session.id);
      return null;
    },
    { name: "enrol", window: RATE_WINDOW_SECONDS, max: 10 },
  );
}
