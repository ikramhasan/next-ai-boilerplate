import "server-only";
import { createHash, createHmac } from "node:crypto";
import { and, eq, isNotNull, lt, sql } from "drizzle-orm";
import { db } from "@/db/client";
import { user } from "@/db/schema/auth";
import { creditGrant } from "@/db/schema/credit";
import { gift, giftClaim, giftCode } from "@/db/schema/gift";
import { env } from "@/env";
import { clientLimitKey, resolveClientIp } from "@/lib/auth/client-ip";
import { mailboxOf } from "@/lib/auth/mailbox";
import { consumeRateLimit } from "@/lib/auth/rate-limit";
import { normalizeGiftCode } from "./code";
import { GIFT_LOOKUPS_PER_IP } from "./limits";

/*
 * Redeeming gift codes (AGENTS.md "Gift codes"), and the only writer of the
 * `gift` kind of `credit_grant`. Admins make and end them in
 * `src/lib/admin/gifts.ts`.
 *
 * One transaction claims the gift for the person's mailbox, counts the use
 * and grants the credits. The database refuses each on its own: a primary
 * key per mailbox, a unique index per account, a check on a code's uses.
 *
 * Locks: the user, the gift (shared, so ending it waits for those under way
 * and nobody redeems after), the claim, the code.
 */

type Transaction = Parameters<Parameters<typeof db.transaction>[0]>[0];

/** What the database keeps of a code. It is random enough to need no salt. */
export function giftCodeHash(code: string): string {
  return createHash("sha256").update(code).digest("hex");
}

function giftClaimHash(email: string): string {
  return createHmac("sha256", env.BETTER_AUTH_SECRET)
    .update(`gift-claim:${mailboxOf(email)}`)
    .digest("hex");
}

/**
 * Why a code gives nothing. `unusable` is every reason to do with the code
 * itself (unknown, ended, expired, used up): which one is not said.
 */
export type GiftRefusal = "unusable" | "already" | "own";

export type GiftResult =
  { ok: true; creditMicros: number } | { ok: false; reason: GiftRefusal };

/** Whether this client may look up another code. */
export async function mayTryGiftCode(headers: Headers): Promise<boolean> {
  const ip = resolveClientIp(headers, env.TRUST_CLOUDFLARE_PROXY);
  // Without a per-client address there is no limit, like the referral
  // codes': one bucket for everyone would let anybody use it up.
  return (
    !ip ||
    (
      await consumeRateLimit(
        `gift-code:${clientLimitKey(ip)}`,
        GIFT_LOOKUPS_PER_IP,
      )
    ).allowed
  );
}

const live = and(
  sql`${gift.endedAt} is null`,
  sql`(${gift.expiresAt} is null or ${gift.expiresAt} > now())`,
);

/** What a gift link says: like redeeming, or that too many were opened. */
export type GiftPreview =
  | { ok: true; creditMicros: number }
  | { ok: false; reason: GiftRefusal | "busy" };

/**
 * What the visitor would get for a code, before they redeem it. `viewer`:
 * the signed-in user; null for a visitor, who learns only whether it works.
 */
export async function previewGift(
  value: unknown,
  viewer: { id: string; email: string } | null,
  headers: Headers,
): Promise<GiftPreview> {
  const code = normalizeGiftCode(value);
  if (!code) {
    return { ok: false, reason: "unusable" };
  }
  if (!(await mayTryGiftCode(headers))) {
    return { ok: false, reason: "busy" };
  }
  const [row] = await db
    .select({
      id: gift.id,
      creditMicros: gift.creditMicros,
      createdBy: gift.createdBy,
      usable: sql<boolean>`${live} and ${giftCode.uses} < ${giftCode.maxUses}`,
    })
    .from(giftCode)
    .innerJoin(gift, eq(gift.id, giftCode.giftId))
    .where(eq(giftCode.codeHash, giftCodeHash(code)));
  if (
    row &&
    viewer &&
    ((await hasGift(db, row.id, viewer.id)) ||
      (await mailboxHadGift(row.id, viewer.email)))
  ) {
    return { ok: false, reason: "already" };
  }
  if (!row?.usable) {
    return { ok: false, reason: "unusable" };
  }
  return viewer && row.createdBy === viewer.id
    ? { ok: false, reason: "own" }
    : { ok: true, creditMicros: row.creditMicros };
}

async function hasGift(
  reader: Pick<typeof db, "select">,
  giftId: string,
  userId: string,
): Promise<boolean> {
  const [row] = await reader
    .select({ id: creditGrant.id })
    .from(creditGrant)
    .where(and(eq(creditGrant.giftId, giftId), eq(creditGrant.userId, userId)));
  return row !== undefined;
}

/** Whether an earlier account on the same mailbox had it. */
async function mailboxHadGift(giftId: string, email: string): Promise<boolean> {
  const [row] = await db
    .select({ giftId: giftClaim.giftId })
    .from(giftClaim)
    .where(
      and(
        eq(giftClaim.giftId, giftId),
        eq(giftClaim.mailboxHash, giftClaimHash(email)),
      ),
    );
  return row !== undefined;
}

/** Thrown to take back the claim when the code turns out to be used up. */
class GiftRefused extends Error {
  readonly reason: GiftRefusal;
  constructor(reason: GiftRefusal) {
    super(`Gift code refused: ${reason}`);
    this.name = "GiftRefused";
    this.reason = reason;
  }
}

/** Give the user a code's credits, once per person and gift. */
export async function redeemGift(
  userId: string,
  value: unknown,
): Promise<GiftResult> {
  const code = normalizeGiftCode(value);
  if (!code) {
    return { ok: false, reason: "unusable" };
  }
  try {
    const creditMicros = await db.transaction((tx) => redeem(tx, userId, code));
    return { ok: true, creditMicros };
  } catch (error) {
    if (error instanceof GiftRefused) {
      return { ok: false, reason: error.reason };
    }
    throw error;
  }
}

async function redeem(
  tx: Transaction,
  userId: string,
  code: string,
): Promise<number> {
  const [owner] = await tx
    .select({ email: user.email })
    .from(user)
    .where(and(eq(user.id, userId), eq(user.emailVerified, true)))
    .for("no key update");
  const [found] = await tx
    .select({
      codeId: giftCode.id,
      giftId: gift.id,
      name: gift.name,
      creditMicros: gift.creditMicros,
      createdBy: gift.createdBy,
      live: sql<boolean>`${live}`,
    })
    .from(giftCode)
    .innerJoin(gift, eq(gift.id, giftCode.giftId))
    .where(eq(giftCode.codeHash, giftCodeHash(code)))
    .for("share", { of: gift });
  if (!(owner && found)) {
    throw new GiftRefused("unusable");
  }
  if (await hasGift(tx, found.giftId, userId)) {
    throw new GiftRefused("already");
  }
  if (!found.live) {
    throw new GiftRefused("unusable");
  }
  // Nobody gives credits to themselves, admins included.
  if (found.createdBy === userId) {
    throw new GiftRefused("own");
  }
  const claimed = await tx
    .insert(giftClaim)
    .values({ giftId: found.giftId, mailboxHash: giftClaimHash(owner.email) })
    .onConflictDoNothing()
    .returning({ giftId: giftClaim.giftId });
  if (claimed.length === 0) {
    throw new GiftRefused("already");
  }
  const used = await tx
    .update(giftCode)
    .set({ uses: sql`${giftCode.uses} + 1` })
    .where(
      and(eq(giftCode.id, found.codeId), lt(giftCode.uses, giftCode.maxUses)),
    )
    .returning({ id: giftCode.id });
  if (used.length === 0) {
    throw new GiftRefused("unusable");
  }
  await tx.insert(creditGrant).values({
    userId,
    kind: "gift",
    amountMicros: found.creditMicros,
    note: found.name,
    giftId: found.giftId,
    giftCodeId: found.codeId,
  });
  return found.creditMicros;
}

/**
 * An account moved to another address: the gifts it had count for that one
 * too, or a new account on it could have them again. Called inside the move
 * (`email-change.ts`), with the user locked.
 */
export async function claimMovedGifts(
  tx: Pick<typeof db, "select" | "insert">,
  userId: string,
  email: string,
): Promise<void> {
  const had = await tx
    .select({ giftId: creditGrant.giftId })
    .from(creditGrant)
    .where(and(eq(creditGrant.userId, userId), isNotNull(creditGrant.giftId)));
  const mailboxHash = giftClaimHash(email);
  const claims = had.flatMap(({ giftId }) =>
    giftId ? [{ giftId, mailboxHash }] : [],
  );
  if (claims.length > 0) {
    await tx.insert(giftClaim).values(claims).onConflictDoNothing();
  }
}

/** Whether this deployment ever made a gift: without one, no field for codes. */
export async function giftsExist(): Promise<boolean> {
  const [row] = await db.select({ id: gift.id }).from(gift).limit(1);
  return row !== undefined;
}
