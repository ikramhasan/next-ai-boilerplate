"use client";

import { startAuthentication } from "@simplewebauthn/browser";
import {
  finishAdminVerification,
  startAdminVerification,
} from "@/lib/auth/admin-verification-actions";

/*
 * The admin passkey check from the browser: a challenge from the server,
 * the authenticator's answer (`navigator.credentials.get()`), and the
 * server's verdict. Opens the admin area to this session for 15 minutes
 * (`admin-verification.ts`).
 */

export type AdminPasskeyCheck =
  | { status: "ok" }
  /** The person closed the browser's prompt, or it timed out. */
  | { status: "cancelled" }
  /** `error`: the server's words, when it gave some. */
  | { status: "failed"; error?: string };

export async function confirmAdminPasskey(): Promise<AdminPasskeyCheck> {
  const start = await startAdminVerification();
  if (!start.ok) {
    return { status: "failed", error: start.error };
  }
  let response: Awaited<ReturnType<typeof startAuthentication>>;
  try {
    response = await startAuthentication({ optionsJSON: start.data });
  } catch (error) {
    // `NotAllowedError`: dismissed, timed out, or no matching passkey here.
    const name = error instanceof Error ? error.name : "";
    return name === "NotAllowedError" || name === "AbortError"
      ? { status: "cancelled" }
      : { status: "failed" };
  }
  const finish = await finishAdminVerification({ response });
  return finish.ok
    ? { status: "ok" }
    : { status: "failed", error: finish.error };
}
