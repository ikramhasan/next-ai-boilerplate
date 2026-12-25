import { sql } from "drizzle-orm";
import {
  bigint,
  check,
  index,
  integer,
  pgTable,
  primaryKey,
  text,
  uuid,
} from "drizzle-orm/pg-core";
// Relative, not `@/`: drizzle-kit loads schema files without tsconfig paths.
import {
  MAX_GIFT_CODES,
  MAX_GIFT_CREDITS,
  MAX_GIFT_PEOPLE,
} from "../../lib/gifts/limits";
import { primaryId, timestamptz } from "../columns";
import { user } from "./auth";

/*
 * Gift codes (`src/lib/gifts/`, AGENTS.md "Gift codes"): credits an admin
 * gives to whoever enters a code. What a person got is a `credit_grant` of
 * kind `gift`; these say what may still be given.
 */

/**
 * One gift: what it is worth, and to how many. Either one code many people
 * share, or many codes for one person each. Never deleted; `ended_at` ends
 * it.
 */
export const gift = pgTable(
  "gift",
  {
    id: primaryId(),
    /** Shown to admins only. */
    name: text().notNull(),
    /** What one person gets. */
    creditMicros: bigint({ mode: "number" }).notNull(),
    codeCount: integer().notNull(),
    usesPerCode: integer().notNull(),
    /** Null: until it is used up or ended. */
    expiresAt: timestamptz(),
    /** The admin who made it; null once their account is gone. */
    createdBy: uuid().references(() => user.id, { onDelete: "set null" }),
    createdAt: timestamptz().notNull().defaultNow(),
    endedAt: timestamptz(),
  },
  (table) => [
    index("gift_created_at_idx").on(table.createdAt),
    index("gift_created_by_idx").on(table.createdBy),
    check(
      "gift_credit_check",
      sql`${table.creditMicros} between 1 and ${sql.raw(String(MAX_GIFT_CREDITS * 1_000_000))}`,
    ),
    check(
      "gift_shape_check",
      sql`(${table.codeCount} = 1 and ${table.usesPerCode} between 1 and ${sql.raw(String(MAX_GIFT_PEOPLE))}) or (${table.usesPerCode} = 1 and ${table.codeCount} between 1 and ${sql.raw(String(MAX_GIFT_CODES))})`,
    ),
  ],
);

/**
 * A code of a gift. The code itself is never stored, only its SHA-256: it is
 * worth money, and shown once, when it is made.
 */
export const giftCode = pgTable(
  "gift_code",
  {
    id: primaryId(),
    giftId: uuid()
      .notNull()
      .references(() => gift.id, { onDelete: "cascade" }),
    /** Hex SHA-256 of the code (`giftCodeHash`). */
    codeHash: text().notNull().unique("gift_code_code_hash_key"),
    /** The code's last four characters, to tell one from another. */
    hint: text().notNull(),
    maxUses: integer().notNull(),
    uses: integer().notNull().default(0),
  },
  (table) => [
    index("gift_code_gift_id_idx").on(table.giftId),
    // Whatever the code does, no code is used more often than it may be.
    check(
      "gift_code_uses_check",
      sql`${table.uses} between 0 and ${table.maxUses}`,
    ),
  ],
);

/**
 * Which mailboxes had a gift, so nobody has it twice through a new account.
 * The key is an HMAC of the mailbox (`giftClaimHash`), never the address,
 * and there is no reference to `user`: a claim outlives the account.
 */
export const giftClaim = pgTable(
  "gift_claim",
  {
    giftId: uuid()
      .notNull()
      .references(() => gift.id, { onDelete: "cascade" }),
    mailboxHash: text().notNull(),
    claimedAt: timestamptz().notNull().defaultNow(),
  },
  (table) => [
    primaryKey({
      name: "gift_claim_pkey",
      columns: [table.giftId, table.mailboxHash],
    }),
  ],
);
