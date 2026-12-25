import "server-only";
import {
  createHash,
  createHmac,
  randomBytes,
  timingSafeEqual,
} from "node:crypto";

/*
 * The two secrets of the new-device emails (`sign-in-devices.ts`). Pure,
 * apart from the randomness.
 */

/** 400 days: the longest a browser keeps a cookie. Renewed at sign-in. */
export const DEVICE_MAX_AGE_SECONDS = 400 * 24 * 60 * 60;

const TOKEN = /^[A-Za-z0-9_-]{43}$/;

/**
 * Over https the name starts with `__Host-`, which browsers accept only from
 * this exact host: another subdomain cannot plant a cookie it knows, have the
 * user sign in with it, and then pass for their device.
 */
export function deviceCookieName(https: boolean): string {
  return https ? "__Host-app.device" : "app.device";
}

/** The device token in a `Cookie` header, if it holds a well-formed one. */
export function readDeviceToken(
  cookies: string | null | undefined,
  https: boolean,
): string | null {
  const name = deviceCookieName(https);
  for (const part of (cookies ?? "").split(";")) {
    const [key, value] = part.trim().split("=", 2);
    if (key === name && value && TOKEN.test(value)) {
      return value;
    }
  }
  return null;
}

export function newDeviceToken(): string {
  return randomBytes(32).toString("base64url");
}

/**
 * What is stored. The user's id is part of it, so the rows of two people who
 * share a browser do not show that they do. A plain hash is enough: the token
 * is 256 random bits, or, if a client made it up, matches nothing.
 */
export function deviceTokenHash(userId: string, token: string): string {
  return createHash("sha256").update(`${userId}:${token}`).digest("base64url");
}

function alertMac(secret: string, alertId: string): string {
  return createHmac("sha256", secret)
    .update(JSON.stringify(["sign-in-alert", alertId]))
    .digest("base64url");
}

/**
 * The token of an email's link. Signed rather than stored, so an email sent
 * again carries the same link and the database holds nothing that opens it.
 */
export function alertToken(secret: string, alertId: string): string {
  return `${alertId}.${alertMac(secret, alertId)}`;
}

const ALERT_TOKEN =
  /^([0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12})\.([A-Za-z0-9_-]{43})$/;

/** The alert a link's token is for, or null when we did not sign it. */
export function alertIdOf(secret: string, token: unknown): string | null {
  const parts = typeof token === "string" ? ALERT_TOKEN.exec(token) : null;
  const [, alertId, mac] = parts ?? [];
  if (!(alertId && mac)) {
    return null;
  }
  return timingSafeEqual(
    Buffer.from(mac),
    Buffer.from(alertMac(secret, alertId)),
  )
    ? alertId
    : null;
}
