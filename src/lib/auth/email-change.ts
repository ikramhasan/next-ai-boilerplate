import "server-only";
import { and, eq, gt, inArray, lt, ne, sql } from "drizzle-orm";
import { db } from "@/db/client";
import {
  authEvent,
  session as sessionTable,
  user as userTable,
  verification,
} from "@/db/schema/auth";
import { emailChange } from "@/db/schema/email-change";
import { waitlistEntry } from "@/db/schema/waitlist";
import { env } from "@/env";
import { describePerson } from "@/lib/analytics/person";
import { mailboxTakenByAnother } from "@/lib/auth/account-rules";
import { authEventValues, recordAuthEvent } from "@/lib/auth/audit";
import {
  type CodeBinding,
  codeMatches,
  generateCode,
  hashCode,
} from "@/lib/auth/email-change-code";
import type {
  EmailChangeProgress,
  EmailChangeStep,
} from "@/lib/auth/email-change-types";
import { isEmailDomainRefused } from "@/lib/auth/email-domains";
import { emailLocale } from "@/lib/auth/notices";
import { consumeRateLimit, emailKey } from "@/lib/auth/rate-limit";
import { switchOff } from "@/lib/billing/auto-top-up-state";
import { claimMovedMailbox } from "@/lib/credits/mailbox-claim";
import { queueEmail } from "@/lib/email/send";
import {
  emailChangeCodeTemplate,
  emailChangedTemplate,
  emailInUseTemplate,
} from "@/lib/email/templates";

/*
 * Changing a user's email address. The address is how the account is
 * recovered (password reset) and how shares find their recipients, so
 * moving it is how accounts are taken over. The rules:
 *
 * - Only a signed-in user, who has just proved who they are (password, or a
 *   fresh sign-in for accounts without one, plus a two-factor code when it
 *   is on: `email-change-actions.ts`), can start one, and only that session
 *   can finish it (`email_change.session_id`; signing out cancels).
 * - A code to the current address, then a code to the new one. Codes are
 *   typed into the session that asked, never links: a link can be clicked
 *   by a mail scanner, or by the owner of another mailbox an attacker has
 *   talked into "confirming", which would attach that mailbox (and the
 *   chats shared with it) to the attacker's account.
 * - Codes: random, stored as a salted HMAC bound to the user, session,
 *   stage and both addresses (`email-change-code.ts`); 15 minutes; 5 wrong
 *   tries per stage end the request (a resend replaces the code but not the
 *   count); 5 requests a day per account. Guessing the current address's
 *   code is then about 25 tries in a million a day, each day's tries
 *   mailing the owner five codes they did not ask for.
 * - The new address is reserved by nothing. It is checked when its code is
 *   sent (5 a day per address, across accounts) and again in the transaction
 *   that moves it (the unique `user.email` and `user.mailbox` are the last
 *   word). An address whose mailbox has another account gets a
 *   notice instead of a code, and the requester sees the same screen either
 *   way: no enumeration.
 * - The move, in one transaction with the user row locked: the address
 *   (still verified: its code proved it), every other session signed out,
 *   every outstanding token of the user (password reset links, sign-in
 *   challenges) spent, and both addresses' waitlist entries deleted (a
 *   kept invitation would let one invitation create an account per move
 *   while sign-ups are closed), and the audit row the cooldown reads. Then
 *   a notice to the old address.
 * - One change a day (`EMAIL_CHANGE_COOLDOWN_MS`, from the audit log).
 * - Every email goes out after the write that makes its code the one in
 *   force, never before.
 */

const EMAIL_CHANGE_CODE_TTL_MS = 15 * 60 * 1000;
const EMAIL_CHANGE_MAX_ATTEMPTS = 5;
/** Codes sent per stage of one request, the first included. */
const EMAIL_CHANGE_MAX_SENDS = 3;
const EMAIL_CHANGE_COOLDOWN_MS = 24 * 60 * 60 * 1000;
/** Requests started per account per day: bounds guessing the first code. */
const PER_USER_LIMIT = { window: 24 * 60 * 60, max: 5 };
/** Codes sent to one new address, across all accounts, per day. */
const NEW_ADDRESS_LIMIT = { window: 24 * 60 * 60, max: 5 };

export type EmailChangeRefusalCode =
  | "same-email"
  | "disposable"
  | "cooldown"
  | "expired"
  | "wrong-code"
  | "too-many-attempts"
  | "too-many-sends"
  | "daily-limit"
  | "unavailable";

/** A refusal the user can be told about; `code` picks the words. */
export class EmailChangeRefusal extends Error {
  readonly code: EmailChangeRefusalCode;
  constructor(code: EmailChangeRefusalCode) {
    super(`Email change refused: ${code}`);
    this.name = "EmailChangeRefusal";
    this.code = code;
  }
}

/** Whose request: always the session's, never the client's. */
export type EmailChangeOwner = { userId: string; sessionId: string };

type Row = typeof emailChange.$inferSelect;

function bindingOf(row: Row): CodeBinding {
  return {
    userId: row.userId,
    sessionId: row.sessionId,
    stage: row.stage,
    currentEmail: row.currentEmail,
    newEmail: row.newEmail,
  };
}

function stepOf(row: Pick<Row, "stage" | "currentEmail" | "newEmail">) {
  return {
    stage: row.stage,
    sentTo: row.stage === "current" ? row.currentEmail : row.newEmail,
  } satisfies EmailChangeStep;
}

function expiry() {
  return new Date(Date.now() + EMAIL_CHANGE_CODE_TTL_MS);
}

async function readOwner(userId: string) {
  const [row] = await db
    .select({
      email: userTable.email,
      name: userTable.name,
      locale: userTable.locale,
    })
    .from(userTable)
    .where(eq(userTable.id, userId));
  return row ?? null;
}

async function changedRecently(userId: string): Promise<boolean> {
  const [row] = await db
    .select({ id: authEvent.id })
    .from(authEvent)
    .where(
      and(
        eq(authEvent.userId, userId),
        eq(authEvent.type, "email_changed"),
        gt(
          authEvent.createdAt,
          new Date(Date.now() - EMAIL_CHANGE_COOLDOWN_MS),
        ),
      ),
    )
    .limit(1);
  return Boolean(row);
}

/**
 * A new code for the row's stage: its hash to store, and `send` to call
 * once the hash is stored (not awaited: an address with an account and one
 * without must answer alike). At stage `new`, an address that has an
 * account gets a notice and no code (`codeHash` null: nothing matches).
 */
async function stageCode(
  row: Pick<Row, "stage" | "currentEmail" | "newEmail">,
  owner: { name: string; locale: string | null },
  binding: CodeBinding,
  headers: Headers | null,
): Promise<{ codeHash: string | null; send: () => void }> {
  const locale = emailLocale(owner, headers);
  if (
    row.stage === "new" &&
    (await mailboxTakenByAnother(row.newEmail, binding.userId))
  ) {
    return {
      codeHash: null,
      send: () => queueEmail(row.newEmail, emailInUseTemplate({ locale })),
    };
  }
  const code = generateCode();
  return {
    codeHash: hashCode(env.BETTER_AUTH_SECRET, binding, code),
    send: () =>
      queueEmail(
        row.stage === "current" ? row.currentEmail : row.newEmail,
        emailChangeCodeTemplate({
          locale,
          name: owner.name,
          code,
          stage: row.stage,
          newEmail: row.newEmail,
          expiresInMinutes: EMAIL_CHANGE_CODE_TTL_MS / 60_000,
        }),
      ),
  };
}

async function withinLimit(
  key: string,
  limit: { window: number; max: number },
) {
  const result = await consumeRateLimit(key, limit);
  if (!result.allowed) {
    throw new EmailChangeRefusal("daily-limit");
  }
}

/**
 * The refusals that need no proof and reveal nothing: checked before the
 * proofs are asked for (a backup code is not spent on a request that
 * cannot go ahead), and again when the request starts.
 */
export async function checkEmailChangeAllowed(
  userId: string,
  newEmail: string,
) {
  const account = await readOwner(userId);
  if (!account) {
    throw new EmailChangeRefusal("expired");
  }
  if (newEmail === account.email.toLowerCase()) {
    throw new EmailChangeRefusal("same-email");
  }
  if (await isEmailDomainRefused(newEmail)) {
    throw new EmailChangeRefusal("disposable");
  }
  if (await changedRecently(userId)) {
    throw new EmailChangeRefusal("cooldown");
  }
  return account;
}

/**
 * Start a change to `newEmail` (already trimmed and lower-cased) for the
 * session's user, who has proved who they are. Replaces any request in
 * progress, and sends a code to the current address.
 */
export async function startEmailChange(
  owner: EmailChangeOwner,
  newEmail: string,
  headers: Headers | null,
): Promise<EmailChangeStep> {
  const account = await checkEmailChangeAllowed(owner.userId, newEmail);
  await withinLimit(`email-change-user:${owner.userId}`, PER_USER_LIMIT);
  const draft = {
    stage: "current" as const,
    currentEmail: account.email,
    newEmail,
  };
  const binding: CodeBinding = { ...owner, ...draft };
  const { codeHash, send } = await stageCode(draft, account, binding, headers);
  const fields = {
    ...owner,
    ...draft,
    codeHash,
    attempts: 0,
    sends: 1,
    expiresAt: expiry(),
  };
  // One request per user: a request from another session (or a second
  // start racing this one) is replaced, never a unique-index error.
  await db
    .insert(emailChange)
    .values(fields)
    .onConflictDoUpdate({
      target: emailChange.userId,
      set: { ...fields, updatedAt: new Date() },
    });
  send();
  await recordAuthEvent({
    type: "email_change_requested",
    userId: owner.userId,
    headers,
  });
  return stepOf(draft);
}

/** The request of this session, if one is in progress (expired or not). */
async function readRequest(owner: EmailChangeOwner): Promise<Row | null> {
  const [row] = await db
    .select()
    .from(emailChange)
    .where(
      and(
        eq(emailChange.userId, owner.userId),
        eq(emailChange.sessionId, owner.sessionId),
      ),
    );
  return row ?? null;
}

async function cancelEmailChange(userId: string): Promise<void> {
  await db.delete(emailChange).where(eq(emailChange.userId, userId));
}

/** The dialog was closed: ends this session's request, no other. */
export async function cancelOwnEmailChange(
  owner: EmailChangeOwner,
): Promise<void> {
  await db
    .delete(emailChange)
    .where(
      and(
        eq(emailChange.userId, owner.userId),
        eq(emailChange.sessionId, owner.sessionId),
      ),
    );
}

/**
 * Count one try against the code in force, atomically, and return the row
 * with it counted. Refuses an expired request, one already out of tries, and one
 * whose account address moved on since it started.
 */
async function claimAttempt(
  owner: EmailChangeOwner,
  currentEmail: string,
): Promise<Row> {
  const [row] = await db
    .update(emailChange)
    .set({ attempts: sql`${emailChange.attempts} + 1` })
    .where(
      and(
        eq(emailChange.userId, owner.userId),
        eq(emailChange.sessionId, owner.sessionId),
        gt(emailChange.expiresAt, new Date()),
        lt(emailChange.attempts, EMAIL_CHANGE_MAX_ATTEMPTS),
      ),
    )
    .returning();
  if (row && row.currentEmail === currentEmail) {
    return row;
  }
  const existing = row ?? (await readRequest(owner));
  if (!existing) {
    throw new EmailChangeRefusal("expired");
  }
  await cancelEmailChange(owner.userId);
  throw new EmailChangeRefusal(
    existing.attempts >= EMAIL_CHANGE_MAX_ATTEMPTS &&
      existing.expiresAt.getTime() > Date.now() &&
      existing.currentEmail === currentEmail
      ? "too-many-attempts"
      : "expired",
  );
}

/**
 * Check a code the session's user typed. The current address's code moves
 * the request on (a code goes to the new address); the new address's code
 * changes the email.
 */
export async function verifyEmailChangeCode(
  owner: EmailChangeOwner,
  code: string,
  headers: Headers | null,
): Promise<EmailChangeProgress> {
  const account = await readOwner(owner.userId);
  if (!account) {
    throw new EmailChangeRefusal("expired");
  }
  const row = await claimAttempt(owner, account.email);
  if (
    !codeMatches(env.BETTER_AUTH_SECRET, row.codeHash, bindingOf(row), code)
  ) {
    // `row.attempts` already counts this try.
    if (row.attempts >= EMAIL_CHANGE_MAX_ATTEMPTS) {
      await cancelEmailChange(owner.userId);
      throw new EmailChangeRefusal("too-many-attempts");
    }
    throw new EmailChangeRefusal("wrong-code");
  }
  if (row.stage === "current") {
    return { kind: "code", step: await advance(row, account, headers) };
  }
  await commit(row, headers);
  queueEmail(
    row.currentEmail,
    emailChangedTemplate({
      locale: emailLocale(account, headers),
      name: account.name,
      newEmail: row.newEmail,
      changedAt: new Date(),
    }),
  );
  return { kind: "done", email: row.newEmail };
}

/** Current address confirmed: on to the new one. */
async function advance(
  row: Row,
  account: { name: string; locale: string | null },
  headers: Headers | null,
): Promise<EmailChangeStep> {
  const next = { ...row, stage: "new" as const };
  // One address cannot be sent codes and notices from many accounts.
  await withinLimit(
    `email-change-to:${emailKey(row.newEmail)}`,
    NEW_ADDRESS_LIMIT,
  );
  const { codeHash, send } = await stageCode(
    next,
    account,
    bindingOf(next),
    headers,
  );
  // Only from the row this code was checked against: a second correct
  // submission racing this one finds it moved on.
  const [updated] = await db
    .update(emailChange)
    .set({
      stage: "new",
      codeHash,
      attempts: 0,
      sends: 1,
      expiresAt: expiry(),
    })
    .where(
      and(
        eq(emailChange.id, row.id),
        eq(emailChange.stage, "current"),
        row.codeHash === null
          ? sql`false`
          : eq(emailChange.codeHash, row.codeHash),
      ),
    )
    .returning();
  if (!updated) {
    throw new EmailChangeRefusal("expired");
  }
  send();
  return stepOf(updated);
}

const UNIQUE_VIOLATION = "23505";

function isUniqueViolation(error: unknown): boolean {
  for (let cause = error; cause; cause = (cause as { cause?: unknown }).cause) {
    if ((cause as { code?: unknown }).code === UNIQUE_VIOLATION) {
      return true;
    }
  }
  return false;
}

/** The move itself, all or nothing. */
async function commit(row: Row, headers: Headers | null): Promise<void> {
  try {
    await db.transaction(async (tx) => {
      const [owner] = await tx
        .select({ email: userTable.email })
        .from(userTable)
        .where(eq(userTable.id, row.userId))
        .for("update");
      // The request still stands as it was checked, for this session.
      const [still] = await tx
        .select({ id: emailChange.id })
        .from(emailChange)
        .where(
          and(
            eq(emailChange.id, row.id),
            eq(emailChange.sessionId, row.sessionId),
            eq(emailChange.stage, "new"),
            gt(emailChange.expiresAt, new Date()),
          ),
        )
        .for("update");
      if (!(owner && still && owner.email === row.currentEmail)) {
        throw new EmailChangeRefusal("expired");
      }
      if (await mailboxTakenByAnother(row.newEmail, row.userId, tx)) {
        throw new EmailChangeRefusal("unavailable");
      }
      await tx
        .update(userTable)
        .set({ email: row.newEmail, emailVerified: true })
        .where(eq(userTable.id, row.userId));
      await claimMovedMailbox(tx, row.userId, row.newEmail);
      // The billing provider files customers by address: whoever has the
      // old one next would be the customer whose saved card we charge.
      await switchOff(tx, row.userId, "card", { forgetCard: true });
      // Password reset links, sign-in challenges: Better Auth keys every
      // one of a user's tokens by the user's id.
      await tx.delete(verification).where(eq(verification.value, row.userId));
      await tx
        .delete(sessionTable)
        .where(
          and(
            eq(sessionTable.userId, row.userId),
            ne(sessionTable.id, row.sessionId),
          ),
        );
      await tx
        .delete(waitlistEntry)
        .where(inArray(waitlistEntry.email, [row.currentEmail, row.newEmail]));
      await tx.delete(emailChange).where(eq(emailChange.userId, row.userId));
      // In the transaction: the cooldown reads it, so it cannot be lost.
      await tx.insert(authEvent).values(
        authEventValues({
          type: "email_changed",
          userId: row.userId,
          headers,
        }),
      );
    });
  } catch (error) {
    if (error instanceof EmailChangeRefusal) {
      await cancelEmailChange(row.userId);
      throw error;
    }
    if (isUniqueViolation(error)) {
      await cancelEmailChange(row.userId);
      throw new EmailChangeRefusal("unavailable");
    }
    throw error;
  }
  // A reset link requested for the old address while the move committed
  // (its token written after the delete above) dies too.
  await db.delete(verification).where(eq(verification.value, row.userId));
  await describePerson(row.userId);
}

/** A new code for the stage in progress; the previous one stops working. */
export async function resendEmailChangeCode(
  owner: EmailChangeOwner,
  headers: Headers | null,
): Promise<EmailChangeStep> {
  const account = await readOwner(owner.userId);
  const row = await readRequest(owner);
  if (
    !(
      account &&
      row &&
      row.expiresAt.getTime() > Date.now() &&
      row.currentEmail === account.email
    )
  ) {
    throw new EmailChangeRefusal("expired");
  }
  if (row.sends >= EMAIL_CHANGE_MAX_SENDS) {
    throw new EmailChangeRefusal("too-many-sends");
  }
  const { codeHash, send } = await stageCode(
    row,
    account,
    bindingOf(row),
    headers,
  );
  // The tries already spent stay spent: a resend is not five more guesses.
  const [updated] = await db
    .update(emailChange)
    .set({
      codeHash,
      sends: sql`${emailChange.sends} + 1`,
      expiresAt: expiry(),
    })
    .where(
      and(
        eq(emailChange.id, row.id),
        eq(emailChange.stage, row.stage),
        lt(emailChange.sends, EMAIL_CHANGE_MAX_SENDS),
        lt(emailChange.attempts, EMAIL_CHANGE_MAX_ATTEMPTS),
      ),
    )
    .returning();
  if (!updated) {
    throw new EmailChangeRefusal("expired");
  }
  send();
  return stepOf(updated);
}
