import "server-only";
import { and, eq, inArray, ne, or, type SQL } from "drizzle-orm";
import { db } from "@/db/client";
import { user } from "@/db/schema/auth";
import { signInUrl } from "@/lib/auth/links";
import { mailboxOf } from "@/lib/auth/mailbox";
import { emailLocale } from "@/lib/auth/notices";
import { consumeRateLimit } from "@/lib/auth/rate-limit";
import { queueEmail } from "@/lib/email/send";
import { accountExistsTemplate } from "@/lib/email/templates";

/*
 * One account per mailbox (AGENTS.md "Who may have an account"). The
 * unique `user.mailbox` is the last word; these are asked first, so the
 * answer can be worded. Accounts from before the rule that share a mailbox
 * keep working: only the oldest holds it, hence the look at the address too.
 */

type Reader = Pick<typeof db, "select">;

function holds(email: string): SQL | undefined {
  return or(
    eq(user.mailbox, mailboxOf(email)),
    eq(user.email, email.trim().toLowerCase()),
  );
}

/** The account that has this mailbox, however the address is spelled. */
export async function accountOfMailbox(email: string) {
  const [row] = await db
    .select({
      id: user.id,
      email: user.email,
      name: user.name,
      locale: user.locale,
    })
    .from(user)
    .where(holds(email))
    .limit(1);
  return row ?? null;
}

/** Whether another account than `userId` has this mailbox. */
export async function mailboxTakenByAnother(
  email: string,
  userId: string,
  reader: Reader = db,
): Promise<boolean> {
  const [row] = await reader
    .select({ id: user.id })
    .from(user)
    .where(and(holds(email), ne(user.id, userId)))
    .limit(1);
  return row !== undefined;
}

/** The addresses among `emails` whose mailbox already has an account. */
export async function addressesWithAccounts(
  reader: Reader,
  emails: readonly string[],
): Promise<Set<string>> {
  if (emails.length === 0) {
    return new Set();
  }
  const rows = await reader
    .select({ email: user.email, mailbox: user.mailbox })
    .from(user)
    .where(
      or(
        inArray(user.mailbox, emails.map(mailboxOf)),
        inArray(user.email, [...emails]),
      ),
    );
  const taken = new Set(rows.flatMap((row) => [row.email, row.mailbox]));
  return new Set(
    emails.filter((email) => taken.has(email) || taken.has(mailboxOf(email))),
  );
}

/** Notices one account can be sent in a day, whoever types its address. */
const NOTICE_LIMIT = { window: 24 * 60 * 60, max: 3 };

/**
 * Tell the owner of a mailbox that it already has an account, and under
 * which spelling. Whoever tried to sign up only ever sees "check your
 * email", so this goes to the account's own address and nowhere else.
 */
export async function notifyAccountExists(
  account: { id: string; email: string; name: string },
  headers: Headers | null,
): Promise<void> {
  const { allowed } = await consumeRateLimit(
    `account-exists:${account.id}`,
    NOTICE_LIMIT,
  );
  if (!allowed) {
    return;
  }
  queueEmail(
    account.email,
    accountExistsTemplate({
      locale: emailLocale(account, headers),
      name: account.name,
      email: account.email,
      url: signInUrl(),
    }),
  );
}
