import "server-only";
import { randomInt } from "node:crypto";
import { count, desc, eq, ilike, or, type SQL, sql } from "drizzle-orm";
import { db } from "@/db/client";
import { user } from "@/db/schema/auth";
import { creditGrant } from "@/db/schema/credit";
import { gift, giftCode } from "@/db/schema/gift";
import { MICRO_CREDITS_PER_CREDIT } from "@/lib/ai/limits";
import { ActionError } from "@/lib/auth/action";
import { type AdminContext, assertAdmin } from "@/lib/auth/session";
import {
  GIFT_CODE_ALPHABET,
  GIFT_CODE_LENGTH,
  normalizeGiftCode,
} from "@/lib/gifts/code";
import { MAX_GIFT_TOTAL_CREDITS } from "@/lib/gifts/limits";
import { giftCodeHash } from "@/lib/gifts/store";
import { insertAdminEvent, requestOrigin } from "./audit";
import { readAppSettings } from "./enforcement";
import { type AdminGiftFilters, escapeLike } from "./filters";

/*
 * Gift codes for admins (`/admin/gifts`, AGENTS.md "Gift codes"): making a
 * gift, ending one, and the list. The codes are returned once, by
 * `createGift`, and nowhere again: only their hash is kept, so neither a
 * stolen admin session nor a copy of the database can spend them. Input is
 * validated by the action; the table's checks bound it again.
 */

function newCode(): string {
  return Array.from(
    { length: GIFT_CODE_LENGTH },
    () => GIFT_CODE_ALPHABET[randomInt(GIFT_CODE_ALPHABET.length)],
  ).join("");
}

export interface NewGift {
  name: string;
  /** Whole credits each person gets. */
  credits: number;
  /** One code `people` can share, or `people` codes for one person each. */
  kind: "shared" | "single";
  people: number;
  expiresAt: Date | null;
}

export async function createGift(
  admin: AdminContext,
  input: NewGift,
): Promise<{ id: string; codes: string[] }> {
  assertAdmin(admin);
  if (input.credits * input.people > MAX_GIFT_TOTAL_CREDITS) {
    throw new ActionError(400, "admin.errors.giftTotal", {
      max: MAX_GIFT_TOTAL_CREDITS,
    });
  }
  if (input.expiresAt && input.expiresAt.getTime() <= Date.now()) {
    throw new ActionError(400, "admin.errors.giftExpiry");
  }
  const origin = await requestOrigin();
  const shared = input.kind === "shared";
  const codes = Array.from({ length: shared ? 1 : input.people }, newCode);
  const usesPerCode = shared ? input.people : 1;
  const creditMicros = input.credits * MICRO_CREDITS_PER_CREDIT;
  const id = await db.transaction(async (tx) => {
    const [row] = await tx
      .insert(gift)
      .values({
        name: input.name,
        creditMicros,
        codeCount: codes.length,
        usesPerCode,
        expiresAt: input.expiresAt,
        createdBy: admin.user.id,
      })
      .returning({ id: gift.id });
    if (!row) {
      throw new Error("The gift was not inserted.");
    }
    await tx.insert(giftCode).values(
      codes.map((code) => ({
        giftId: row.id,
        codeHash: giftCodeHash(code),
        hint: code.slice(-4),
        maxUses: usesPerCode,
      })),
    );
    await insertAdminEvent(tx, {
      admin,
      origin,
      action: "gift.create",
      details: {
        giftId: row.id,
        name: input.name,
        creditMicros,
        codes: codes.length,
        usesPerCode,
        expiresAt: input.expiresAt?.toISOString() ?? null,
      },
    });
    return row.id;
  });
  return { id, codes };
}

/** Stop a gift's codes. Credits already given stay with their owners. */
export async function endGift(
  admin: AdminContext,
  input: { id: string },
): Promise<{ ended: boolean }> {
  assertAdmin(admin);
  const origin = await requestOrigin();
  return db.transaction(async (tx) => {
    // Waits for redemptions under way, so the count below is final.
    const [row] = await tx
      .select()
      .from(gift)
      .where(eq(gift.id, input.id))
      .for("update");
    if (!row) {
      throw new ActionError(404, "admin.errors.giftMissing");
    }
    if (row.endedAt) {
      return { ended: false };
    }
    await tx
      .update(gift)
      .set({ endedAt: new Date() })
      .where(eq(gift.id, row.id));
    const [uses] = await tx
      .select({
        used: sql<number>`coalesce(sum(${giftCode.uses}), 0)`.mapWith(Number),
      })
      .from(giftCode)
      .where(eq(giftCode.giftId, row.id));
    await insertAdminEvent(tx, {
      admin,
      origin,
      action: "gift.end",
      details: {
        giftId: row.id,
        name: row.name,
        used: uses?.used ?? 0,
        total: row.codeCount * row.usesPerCode,
      },
    });
    return { ended: true };
  });
}

export type AdminGiftStatus = "active" | "usedUp" | "expired" | "ended";

export interface AdminGiftRow {
  id: string;
  name: string;
  creditMicros: number;
  codeCount: number;
  /** People who had it, of how many may. */
  used: number;
  total: number;
  status: AdminGiftStatus;
  createdAt: Date;
  expiresAt: Date | null;
  /** Of a shared code, its last four characters; null for a batch. */
  hint: string | null;
}

/** The code an admin searched for (someone says theirs does not work). */
export interface AdminGiftCodeMatch {
  hint: string;
  used: boolean;
  /** Who redeemed a single-use code; null when nobody, or they are gone. */
  redeemedBy: { id: string; email: string; at: Date } | null;
}

export interface AdminGiftList {
  rows: AdminGiftRow[];
  match: AdminGiftCodeMatch | null;
  total: number;
  page: number;
  pageSize: number;
  pageCount: number;
  /** The markup in force: what the form's cost figure is reckoned with. */
  markupBps: number;
}

function statusOf(
  row: { endedAt: Date | null; expiresAt: Date | null; used: number },
  total: number,
  now: Date,
): AdminGiftStatus {
  if (row.used >= total) {
    return "usedUp";
  }
  if (row.endedAt) {
    return "ended";
  }
  return row.expiresAt && row.expiresAt <= now ? "expired" : "active";
}

/** The code `q` spells out, with its gift; null when it is no code of ours. */
async function findCode(q: string | undefined) {
  const code = normalizeGiftCode(q);
  if (!code) {
    return null;
  }
  const [row] = await db
    .select({
      giftId: giftCode.giftId,
      hint: giftCode.hint,
      uses: giftCode.uses,
      maxUses: giftCode.maxUses,
      userId: user.id,
      email: user.email,
      at: creditGrant.createdAt,
    })
    .from(giftCode)
    .leftJoin(creditGrant, eq(creditGrant.giftCodeId, giftCode.id))
    .leftJoin(user, eq(user.id, creditGrant.userId))
    .where(eq(giftCode.codeHash, giftCodeHash(code)))
    .limit(1);
  return row ?? null;
}

function matchOf(
  row: NonNullable<Awaited<ReturnType<typeof findCode>>>,
): AdminGiftCodeMatch {
  return {
    hint: row.hint,
    used: row.uses >= row.maxUses,
    redeemedBy:
      row.maxUses === 1 && row.userId && row.email && row.at
        ? { id: row.userId, email: row.email, at: row.at }
        : null,
  };
}

/** Newest first; `q` is part of a name, or a whole code. */
export async function listGifts(
  admin: AdminContext,
  filters: AdminGiftFilters,
): Promise<AdminGiftList> {
  assertAdmin(admin);
  const found = await findCode(filters.q);
  const where: SQL | undefined = filters.q
    ? or(
        ilike(gift.name, `%${escapeLike(filters.q)}%`),
        found ? eq(gift.id, found.giftId) : undefined,
      )
    : undefined;
  const [[totals], settings] = await Promise.all([
    db.select({ total: count() }).from(gift).where(where),
    readAppSettings(),
  ]);
  const total = totals?.total ?? 0;
  const pageCount = Math.max(1, Math.ceil(total / filters.pageSize));
  const page = Math.min(filters.page, pageCount);
  const rows = await db
    .select({
      id: gift.id,
      name: gift.name,
      creditMicros: gift.creditMicros,
      codeCount: gift.codeCount,
      usesPerCode: gift.usesPerCode,
      createdAt: gift.createdAt,
      expiresAt: gift.expiresAt,
      endedAt: gift.endedAt,
      used: sql<number>`sum(${giftCode.uses})`.mapWith(Number),
      hint: sql<
        string | null
      >`case when ${gift.codeCount} = 1 then min(${giftCode.hint}) end`,
    })
    .from(gift)
    .innerJoin(giftCode, eq(giftCode.giftId, gift.id))
    .where(where)
    .groupBy(gift.id)
    .orderBy(desc(gift.createdAt), desc(gift.id))
    .limit(filters.pageSize)
    .offset((page - 1) * filters.pageSize);
  const now = new Date();
  return {
    rows: rows.map(({ usesPerCode, endedAt, ...row }) => {
      const people = row.codeCount * usesPerCode;
      return {
        ...row,
        total: people,
        status: statusOf({ ...row, endedAt }, people, now),
      };
    }),
    match: found ? matchOf(found) : null,
    total,
    page,
    pageSize: filters.pageSize,
    pageCount,
    markupBps: settings.creditMarkupBps,
  };
}
