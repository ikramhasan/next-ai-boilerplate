import "server-only";
import {
  and,
  count,
  eq,
  gt,
  gte,
  inArray,
  isNotNull,
  isNull,
  lt,
  or,
  sql,
} from "drizzle-orm";
import { db } from "@/db/client";
import {
  passkey,
  session as sessionTable,
  signInDevice,
  user as userTable,
} from "@/db/schema/auth";
import { env } from "@/env";
import { DEFAULT_LOCALE, isLocale } from "@/i18n/config";
import { recordAuthEvent } from "@/lib/auth/audit";
import { userHasPassword } from "@/lib/auth/data";
import { deviceOf } from "@/lib/auth/device-name";
import {
  alertIdOf,
  alertToken,
  DEVICE_MAX_AGE_SECONDS,
  deviceTokenHash,
  readDeviceToken,
} from "@/lib/auth/device-token";
import { signInAlertUrl } from "@/lib/auth/links";
import { consumeRateLimit } from "@/lib/auth/rate-limit";
import type { SignInAlert } from "@/lib/auth/sign-in-alert-types";
import { sendEmail } from "@/lib/email/send";
import { newSignInTemplate } from "@/lib/email/templates";
import { localOnly, log } from "@/lib/log";

/*
 * "New sign-in to your account": an email when an account is opened on a new
 * device, with a link that signs that device out. AGENTS.md "Sign-in alerts";
 * the reasoning is in docs/architecture.md.
 *
 * - A device is a browser holding our cookie (`device-token.ts`), never a
 *   user agent (they change weekly, and an attacker picks theirs) or an
 *   address (phones change it all day).
 * - A device counts as recognized only once the email about it was accepted
 *   for delivery, so there is no way to become recognized unannounced. The
 *   one exception is an account's first sign-in.
 * - Rows wait in Postgres until their email is out (`settledAt`): the request
 *   only tries first, the scheduler tries again.
 */

const DAY_MS = 24 * 60 * 60 * 1000;

/**
 * Emails one account gets. Past these, new devices wait and the next email
 * names them all, so a burst of sign-ins never hides one of them.
 */
const ALERT_LIMIT = { window: 60 * 60, max: 3 };

/** How long an email's link works. */
const LINK_TTL_MS = 30 * DAY_MS;

/** An email the server did not accept is tried again, for a day. */
const RETRY_AFTER_MS = 15 * 60 * 1000;
const RETRY_FOR_MS = DAY_MS;

/** Work one scheduler pass takes on. */
const PASS_LIMIT = 200;

const isHttps = () => env.BETTER_AUTH_URL.startsWith("https:");

/** The device token this browser sent, if any. */
export function deviceTokenOf(headers: Headers | null): string | null {
  return readDeviceToken(headers?.get("cookie"), isHttps());
}

// --- Noting sign-ins ------------------------------------------------------------

type SignIn = {
  user: { id: string; locale?: unknown };
  sessionId: string;
  /** What this browser's cookie holds from now on. */
  token: string;
  userAgent: string | null;
};

/**
 * Note the device of a session that just began, and email the user when it
 * is new. Returns once the row is written; the email goes out on its own.
 */
export async function noteSignIn(signIn: SignIn): Promise<void> {
  const { user, sessionId, token, userAgent } = signIn;
  const unsettled = await db.transaction(async (tx) => {
    // The account's first sign-in (or the first since devices are noted).
    const first = await tx
      .update(userTable)
      .set({ devicesKnownSince: new Date() })
      .where(
        and(eq(userTable.id, user.id), isNull(userTable.devicesKnownSince)),
      )
      .returning({ id: userTable.id });
    const now = new Date();
    const [device] = await tx
      .insert(signInDevice)
      .values({
        userId: user.id,
        tokenHash: deviceTokenHash(user.id, token),
        ...(first.length > 0
          ? { settledAt: now }
          : {
              ...deviceOf(userAgent),
              locale: isLocale(user.locale) ? user.locale : null,
            }),
      })
      .onConflictDoUpdate({
        target: signInDevice.tokenHash,
        set: { lastSignInAt: now },
      })
      .returning({ id: signInDevice.id, settledAt: signInDevice.settledAt });
    if (!device) {
      return false;
    }
    await tx
      .update(sessionTable)
      .set({ deviceId: device.id })
      .where(eq(sessionTable.id, sessionId));
    return device.settledAt === null;
  });
  if (unsettled) {
    alertUser(user.id).catch(logFailure);
  }
}

function logFailure(error: unknown) {
  log.error(
    "[auth] failed to send a new sign-in email",
    localOnly(error instanceof Error ? error.message : String(error)),
  );
}

export type LiveSession = {
  id: string;
  userId: string;
  deviceId: string | null;
};

/** The live session a request came with, by its token. */
export async function findLiveSession(
  token: string,
): Promise<LiveSession | null> {
  const [row] = await db
    .select({
      id: sessionTable.id,
      userId: sessionTable.userId,
      deviceId: sessionTable.deviceId,
    })
    .from(sessionTable)
    .where(
      and(
        eq(sessionTable.token, token),
        gt(sessionTable.expiresAt, new Date()),
      ),
    );
  return row ?? null;
}

/**
 * A session that replaced another (a password change, turning two-factor on
 * or off) is still that device's: the email's link must end it too. One
 * signed out by the link meanwhile does not live on in its replacement.
 */
export async function carryDevice(
  deviceId: string,
  sessionId: string,
): Promise<void> {
  await db.transaction(async (tx) => {
    const [device] = await tx
      .select({ endedAt: signInDevice.endedAt })
      .from(signInDevice)
      .where(eq(signInDevice.id, deviceId))
      .for("update");
    if (device?.endedAt) {
      await tx.delete(sessionTable).where(eq(sessionTable.id, sessionId));
    } else if (device) {
      await tx
        .update(sessionTable)
        .set({ deviceId })
        .where(eq(sessionTable.id, sessionId));
    }
  });
}

/**
 * The user signed out everywhere else or replaced the password: devices they
 * were emailed about lately are new again, except the browser they did it
 * from. Older ones stay recognized, or every reset would set off an email per
 * device. Never throws: what the user asked for has happened already.
 */
export async function forgetAlertedDevices(
  userId: string,
  headers: Headers | null,
): Promise<void> {
  const token = deviceTokenOf(headers);
  try {
    await db
      .update(signInDevice)
      .set({ tokenHash: null })
      .where(
        and(
          eq(signInDevice.userId, userId),
          isNotNull(signInDevice.alertId),
          gt(signInDevice.createdAt, new Date(Date.now() - LINK_TTL_MS)),
          token
            ? sql`${signInDevice.tokenHash} is distinct from ${deviceTokenHash(userId, token)}`
            : undefined,
        ),
      );
  } catch (error) {
    log.error("[auth] failed to forget devices", error);
  }
}

// --- The email -------------------------------------------------------------------

/** Email the user about every new device still waiting, within the limit. */
export async function alertUser(userId: string): Promise<void> {
  const alertId = await db.transaction(async (tx) => {
    const waiting = await tx
      .select({ id: signInDevice.id })
      .from(signInDevice)
      .where(
        and(
          eq(signInDevice.userId, userId),
          isNull(signInDevice.settledAt),
          isNull(signInDevice.alertId),
        ),
      )
      .for("update", { skipLocked: true });
    if (waiting.length === 0) {
      return null;
    }
    const { allowed } = await consumeRateLimit(
      `sign-in-alert:${userId}`,
      ALERT_LIMIT,
      1,
      tx,
    );
    if (!allowed) {
      return null;
    }
    const id = crypto.randomUUID();
    await tx
      .update(signInDevice)
      .set({ alertId: id, alertTriedAt: new Date() })
      .where(
        inArray(
          signInDevice.id,
          waiting.map((row) => row.id),
        ),
      );
    return id;
  });
  if (alertId) {
    await sendAlert(alertId);
  }
}

/**
 * Send one alert's email; its devices are recognized once it was accepted.
 * No name in it: a second email may follow a change someone else made to the
 * account, and a name is free text. The language is the one the account had
 * before the sign-in, for the same reason.
 */
async function sendAlert(alertId: string): Promise<void> {
  const devices = await db
    .select({
      browser: signInDevice.browser,
      os: signInDevice.os,
      at: signInDevice.createdAt,
      locale: signInDevice.locale,
      email: userTable.email,
    })
    .from(signInDevice)
    .innerJoin(userTable, eq(userTable.id, signInDevice.userId))
    .where(eq(signInDevice.alertId, alertId))
    .orderBy(signInDevice.createdAt);
  const [first] = devices;
  if (!first) {
    return;
  }
  await sendEmail(
    first.email,
    newSignInTemplate({
      locale: isLocale(first.locale) ? first.locale : DEFAULT_LOCALE,
      devices,
      url: signInAlertUrl(alertToken(env.BETTER_AUTH_SECRET, alertId)),
    }),
    // Sent twice after a crash, it shows once in most mail apps.
    {
      messageId: `<sign-in-${alertId}@${new URL(env.BETTER_AUTH_URL).hostname}>`,
    },
  );
  await db
    .update(signInDevice)
    .set({ settledAt: new Date() })
    .where(eq(signInDevice.alertId, alertId));
}

/**
 * The scheduler's pass: emails that were held back by the limit, or whose
 * server died before sending, then those the mail server did not accept.
 */
export async function sendDueSignInAlerts(now = new Date()): Promise<number> {
  const waiting = await db
    .select({ userId: signInDevice.userId })
    .from(signInDevice)
    .where(and(isNull(signInDevice.settledAt), isNull(signInDevice.alertId)))
    .groupBy(signInDevice.userId)
    // Accounts held back by the limit must not crowd out the others.
    .orderBy(sql`random()`)
    .limit(PASS_LIMIT);
  for (const { userId } of waiting) {
    await alertUser(userId).catch(logFailure);
  }
  const retried = await db
    .update(signInDevice)
    .set({ alertTriedAt: now })
    .where(
      and(
        isNull(signInDevice.settledAt),
        isNotNull(signInDevice.alertId),
        lt(signInDevice.alertTriedAt, new Date(now.getTime() - RETRY_AFTER_MS)),
        gt(signInDevice.lastSignInAt, new Date(now.getTime() - RETRY_FOR_MS)),
      ),
    )
    .returning({ alertId: signInDevice.alertId });
  const alerts = new Set(retried.flatMap((row) => row.alertId ?? []));
  for (const alertId of alerts) {
    await sendAlert(alertId).catch(logFailure);
  }
  return waiting.length + alerts.size;
}

/**
 * Rows go when nothing needs them: a browser not signed in from since its
 * cookie ran out, or one no longer recognized whose link has run out too.
 */
export async function pruneSignInDevices(now = new Date()): Promise<number> {
  const before = (ms: number) => new Date(now.getTime() - ms);
  const removed = await db
    .delete(signInDevice)
    .where(
      or(
        lt(signInDevice.lastSignInAt, before(DEVICE_MAX_AGE_SECONDS * 1000)),
        and(
          isNull(signInDevice.tokenHash),
          lt(signInDevice.lastSignInAt, before(LINK_TTL_MS + DAY_MS)),
        ),
      ),
    )
    .returning({ id: signInDevice.id });
  return removed.length;
}

// --- The link --------------------------------------------------------------------

/** The devices a link is about, or none when it is not ours or ran out. */
async function devicesOfAlert(alertId: string) {
  return db
    .select({
      id: signInDevice.id,
      userId: signInDevice.userId,
      browser: signInDevice.browser,
      os: signInDevice.os,
      at: signInDevice.createdAt,
      endedAt: signInDevice.endedAt,
    })
    .from(signInDevice)
    .where(
      and(
        eq(signInDevice.alertId, alertId),
        gte(signInDevice.alertTriedAt, new Date(Date.now() - LINK_TTL_MS)),
      ),
    )
    .orderBy(signInDevice.createdAt);
}

/**
 * What the link's page shows. Reading changes nothing: mail scanners open
 * links. It works signed out, since the owner may read the email anywhere,
 * and gives away only what the email already said.
 */
export async function readSignInAlert(
  token: unknown,
  currentSessionId: string | null,
): Promise<SignInAlert> {
  const alertId = alertIdOf(env.BETTER_AUTH_SECRET, token);
  const devices = alertId ? await devicesOfAlert(alertId) : [];
  const [first] = devices;
  if (!first) {
    return { status: "invalid" };
  }
  if (devices.every((device) => device.endedAt)) {
    const [hasPassword, [added]] = await Promise.all([
      userHasPassword(first.userId),
      db
        .select({ total: count() })
        .from(passkey)
        .where(
          and(
            eq(passkey.userId, first.userId),
            gte(passkey.createdAt, first.at),
          ),
        ),
    ]);
    return {
      status: "ended",
      hasPassword,
      passkeyAdded: (added?.total ?? 0) > 0,
    };
  }
  const [current] = currentSessionId
    ? await db
        .select({ deviceId: sessionTable.deviceId })
        .from(sessionTable)
        .where(eq(sessionTable.id, currentSessionId))
    : [];
  return {
    status: "open",
    devices: devices.map(({ id, browser, os, at }) => ({
      id,
      browser,
      os,
      at,
      current: id === current?.deviceId,
    })),
  };
}

/**
 * Sign out the devices a link is about: every session started there, and
 * those that replaced one. They are new devices again. All the link can do;
 * using it twice changes nothing more. False when the link is not valid.
 */
export async function endSignInAlert(
  token: unknown,
  headers: Headers,
): Promise<boolean> {
  const alertId = alertIdOf(env.BETTER_AUTH_SECRET, token);
  const devices = alertId ? await devicesOfAlert(alertId) : [];
  const [first] = devices;
  if (!first) {
    return false;
  }
  const ids = devices.map((device) => device.id);
  const ended = await db.transaction(async (tx) => {
    const marked = await tx
      .update(signInDevice)
      .set({ tokenHash: null, endedAt: new Date() })
      .where(and(inArray(signInDevice.id, ids), isNull(signInDevice.endedAt)))
      .returning({ id: signInDevice.id });
    await tx.delete(sessionTable).where(inArray(sessionTable.deviceId, ids));
    return marked.length;
  });
  if (ended > 0) {
    await recordAuthEvent({
      type: "session_revoked",
      userId: first.userId,
      headers,
      detail: { via: "email", devices: ended },
    });
  }
  return true;
}
