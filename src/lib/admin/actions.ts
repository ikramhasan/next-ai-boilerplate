"use server";

import { z } from "zod";
import { type ActionResult, runAdminAction } from "@/lib/auth/action";
import * as mutations from "./mutations";

/*
 * The admin's server actions. Every one is a public POST endpoint, so each
 * goes through `runAdminAction`: the admin check (anyone else gets a 404
 * result), zod, a per-admin rate limit, and a fresh session (`sudo`): a
 * `{ ok: false, code: "reauthenticate" }` result means "ask for the
 * password with `confirmPassword` (src/lib/auth/actions.ts) and send the
 * same action again".
 */

const NANO_USD_PER_USD = 1_000_000_000;
/** The highest per-user daily cap an admin can set, in dollars. */
const MAX_CAP_USD = 100_000;

const userIdSchema = z.object({ userId: z.uuid("Unknown user.") });

const banSchema = z.object({
  userId: z.uuid("Unknown user."),
  reason: z
    .string()
    .trim()
    .min(1, "Give a reason (only admins see it).")
    .max(500, "Use 500 characters or fewer."),
  /** ISO date-time; omitted or null: until lifted. */
  expiresAt: z.iso
    .datetime({ offset: true, message: "Pick a valid end date." })
    .nullish(),
});

/** Suspend an account (sudo). */
export async function banUser(
  input: unknown,
): Promise<ActionResult<{ sessionsRevoked: number; turnsStopped: number }>> {
  return runAdminAction(
    banSchema,
    input,
    (data, admin) =>
      mutations.banUser(admin, {
        userId: data.userId,
        reason: data.reason,
        expiresAt: data.expiresAt ? new Date(data.expiresAt) : null,
      }),
    { sudo: true },
  );
}

/** Lift a ban (sudo). */
export async function unbanUser(
  input: unknown,
): Promise<ActionResult<{ wasBanned: boolean }>> {
  return runAdminAction(
    userIdSchema,
    input,
    (data, admin) => mutations.unbanUser(admin, data),
    { sudo: true },
  );
}

/** Sign a user out of every device (sudo). */
export async function revokeUserSessions(
  input: unknown,
): Promise<ActionResult<{ sessionsRevoked: number }>> {
  return runAdminAction(
    userIdSchema,
    input,
    (data, admin) => mutations.revokeUserSessions(admin, data),
    { sudo: true },
  );
}

const spendCapSchema = z.object({
  userId: z.uuid("Unknown user."),
  /** Dollars per UTC day; 0 blocks spending; null restores the default. */
  capUsd: z
    .number("Enter an amount in dollars.")
    .finite()
    .min(0, "The cap cannot be negative.")
    .max(MAX_CAP_USD, `Use at most ${MAX_CAP_USD} dollars.`)
    .nullable(),
});

/** Set or clear a user's daily spend cap (sudo). */
export async function setUserSpendCap(
  input: unknown,
): Promise<ActionResult<{ capNanoUsd: number | null }>> {
  return runAdminAction(
    spendCapSchema,
    input,
    (data, admin) =>
      mutations.setUserSpendCap(admin, {
        userId: data.userId,
        capNanoUsd:
          data.capUsd === null
            ? null
            : Math.round(data.capUsd * NANO_USD_PER_USD),
      }),
    { sudo: true },
  );
}

const switchSchema = z.object({ enabled: z.boolean() });

/** Open or close sign-ups (sudo). */
export async function setSignupsEnabled(
  input: unknown,
): Promise<ActionResult<{ enabled: boolean }>> {
  return runAdminAction(
    switchSchema,
    input,
    (data, admin) =>
      mutations.setAppSwitch(admin, {
        name: "signupsEnabled",
        enabled: data.enabled,
      }),
    { sudo: true },
  );
}

/** Pause or resume new chat turns for everyone, admins included (sudo). */
export async function setChatEnabled(
  input: unknown,
): Promise<ActionResult<{ enabled: boolean }>> {
  return runAdminAction(
    switchSchema,
    input,
    (data, admin) =>
      mutations.setAppSwitch(admin, {
        name: "chatEnabled",
        enabled: data.enabled,
      }),
    { sudo: true },
  );
}
