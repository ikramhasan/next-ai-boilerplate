import "server-only";
import { createHmac, timingSafeEqual } from "node:crypto";
import { env } from "@/env";

/*
 * Who asked for a connect link, carried by its callback address. The
 * provider's hosted page connects whoever opens the link to the account it
 * was made for: someone could send their own link to a victim, whose Gmail
 * would then be the sender's to read. The callback compares the two and
 * takes such a connection back (`removeForeignAccount`). Signed, so an edited
 * address cannot point that at anyone's working connection.
 */

export interface LinkOwner {
  userId: string;
  mintedAt: Date;
}

function signatureOf(userId: string, toolkit: string, at: number): string {
  return createHmac("sha256", env.BETTER_AUTH_SECRET)
    .update(`connect-link:${userId}:${toolkit}:${at}`)
    .digest("base64url");
}

export function signLinkOwner(userId: string, toolkit: string): string {
  const at = Date.now();
  return [userId, at, signatureOf(userId, toolkit, at)].join(".");
}

/**
 * The owner a callback address names, or null when it was not made here. It
 * never expires: someone who signs in hours later is still not the owner, and
 * only a connection made after the link can be taken back with it.
 */
export function readLinkOwner(
  value: string | undefined,
  toolkit: string,
): LinkOwner | null {
  const [userId, at, signature, ...rest] = value?.split(".") ?? [];
  if (!(userId && at && signature) || rest.length > 0) {
    return null;
  }
  const minted = Number(at);
  const given = Buffer.from(signature);
  const expected = Buffer.from(signatureOf(userId, toolkit, minted));
  if (given.length !== expected.length || !timingSafeEqual(given, expected)) {
    return null;
  }
  return { userId, mintedAt: new Date(minted) };
}
