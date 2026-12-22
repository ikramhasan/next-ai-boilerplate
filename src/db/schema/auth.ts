import {
  bigint,
  boolean,
  index,
  integer,
  jsonb,
  pgTable,
  text,
  unique,
  uniqueIndex,
  uuid,
} from "drizzle-orm/pg-core";
// Relative, not `@/`: drizzle-kit loads schema files without tsconfig paths.
import { primaryId, timestamps, timestamptz } from "../columns";

/*
 * Better Auth's tables (user, session, account, verification, two-factor,
 * passkey, rate limit) plus the app's own `auth_event` audit log.
 *
 * Every id is a Postgres-generated UUIDv7 (`advanced.database.generateId:
 * "uuid"` in `src/lib/auth/auth.ts` lets the database fill it in). Tables a
 * feature adds for user-owned data reference the user like this:
 *
 *   userId: uuid().notNull().references(() => user.id, { onDelete: "cascade" }),
 *
 * and every query on them filters by the id from `requireUser()`.
 *
 * Property names are what Better Auth's Drizzle adapter maps its fields to,
 * so do not rename them; the columns themselves come out snake_case.
 */

/** A reference to the owning user that disappears with the account. */
const ownerId = () =>
  uuid()
    .notNull()
    .references(() => user.id, { onDelete: "cascade" });

export const user = pgTable("user", {
  id: primaryId(),
  name: text().notNull(),
  /** Always stored lowercase by Better Auth. */
  email: text().notNull().unique("user_email_key"),
  /**
   * The inbox behind `email` (`mailboxOf`, src/lib/auth/mailbox.ts): one
   * account each. Written only by a trigger (drizzle/0032), whoever writes
   * the row. Null: an account from before the rule whose mailbox an older
   * account already held.
   */
  mailbox: text().unique("user_mailbox_key"),
  emailVerified: boolean().notNull().default(false),
  /**
   * Our avatar route (`/api/avatar?v=...`) or null. Clients can never set it:
   * the auth hooks reject an `image` in sign-up and update-user requests.
   */
  image: text(),
  /** Storage key of the current avatar. Server-only (`input: false`). */
  avatarKey: text(),
  twoFactorEnabled: boolean().default(false),
  /**
   * The language the user chose (`src/i18n/config.ts`), or null when they
   * never chose: the browser's language applies. Set by `setLocale`, at
   * sign-up, and at sign-in from a browser with a chosen language; given to
   * a browser without one at sign-in (`settleLocale`, security-plugin.ts).
   */
  locale: text(),
  ...timestamps(),
});

export const session = pgTable(
  "session",
  {
    id: primaryId(),
    expiresAt: timestamptz().notNull(),
    /** Opaque random token; the cookie carries it signed. */
    token: text().notNull().unique("session_token_key"),
    ipAddress: text(),
    userAgent: text(),
    userId: ownerId(),
    /** When the user last re-entered their password in this session. */
    reauthenticatedAt: timestamptz(),
    ...timestamps(),
  },
  (table) => [index("session_user_id_idx").on(table.userId)],
);

export const account = pgTable(
  "account",
  {
    id: primaryId(),
    accountId: text().notNull(),
    providerId: text().notNull(),
    userId: ownerId(),
    accessToken: text(),
    refreshToken: text(),
    idToken: text(),
    accessTokenExpiresAt: timestamptz(),
    refreshTokenExpiresAt: timestamptz(),
    scope: text(),
    /** scrypt hash, credential accounts only. */
    password: text(),
    ...timestamps(),
  },
  (table) => [
    index("account_user_id_idx").on(table.userId),
    // A unique index, not `unique()`: see "Composite unique keys" in AGENTS.md.
    uniqueIndex("account_provider_id_account_id_key").on(
      table.providerId,
      table.accountId,
    ),
  ],
);

export const verification = pgTable(
  "verification",
  {
    id: primaryId(),
    /** Hashed (`verification.storeIdentifier: "hashed"`). */
    identifier: text().notNull(),
    value: text().notNull(),
    expiresAt: timestamptz().notNull(),
    ...timestamps(),
  },
  (table) => [
    index("verification_identifier_idx").on(table.identifier),
    index("verification_value_idx").on(table.value),
  ],
);

export const twoFactor = pgTable(
  "two_factor",
  {
    id: primaryId(),
    /** Encrypted TOTP secret. */
    secret: text().notNull(),
    /** Encrypted backup codes. */
    backupCodes: text().notNull(),
    userId: ownerId(),
    verified: boolean().default(true),
    failedVerificationCount: integer().default(0),
    lockedUntil: timestamptz(),
  },
  (table) => [
    index("two_factor_secret_idx").on(table.secret),
    unique("two_factor_user_id_key").on(table.userId),
  ],
);

export const passkey = pgTable(
  "passkey",
  {
    id: primaryId(),
    name: text(),
    publicKey: text().notNull(),
    userId: ownerId(),
    credentialID: text().notNull(),
    counter: integer().notNull(),
    deviceType: text().notNull(),
    backedUp: boolean().notNull(),
    transports: text(),
    createdAt: timestamptz().defaultNow(),
    aaguid: text(),
  },
  (table) => [
    index("passkey_user_id_idx").on(table.userId),
    unique("passkey_credential_id_key").on(table.credentialID),
  ],
);

/**
 * Rate-limit counters, shared by Better Auth (`ip|path` keys) and the app's
 * own limits (`app:` keys, see `src/lib/auth/rate-limit.ts`).
 */
export const rateLimit = pgTable("rate_limit", {
  id: primaryId(),
  key: text().notNull().unique("rate_limit_key_key"),
  count: integer().notNull(),
  /** Epoch milliseconds of the request that opened the current window. */
  lastRequest: bigint({ mode: "number" }).notNull().default(0),
});

/**
 * Security audit log. Never holds passwords, tokens, codes or secrets.
 * `userId` is nulled when the account is deleted so the trail outlives it
 * without pointing at a person.
 */
export const authEvent = pgTable(
  "auth_event",
  {
    id: primaryId(),
    type: text().notNull(),
    userId: uuid().references(() => user.id, { onDelete: "set null" }),
    ipAddress: text(),
    userAgent: text(),
    /** Small non-secret context, e.g. `{ method: "passkey" }`. */
    detail: jsonb().$type<Record<string, string | number | boolean | null>>(),
    createdAt: timestamptz().notNull().defaultNow(),
  },
  (table) => [
    index("auth_event_user_id_created_at_idx").on(
      table.userId,
      table.createdAt,
    ),
    index("auth_event_type_created_at_idx").on(table.type, table.createdAt),
  ],
);

export type User = typeof user.$inferSelect;
export type AuthEvent = typeof authEvent.$inferSelect;
