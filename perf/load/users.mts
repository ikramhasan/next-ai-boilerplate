import type { Client } from "pg";
import { database, type Session, signIn } from "../../e2e/chat-helpers.mts";

/*
 * Real accounts, new ones for every run, one per simulated person: the app
 * allows a user three answers at once and twenty new ones a minute, and the
 * test keeps those limits on. They stay in the database, like the ones the
 * end-to-end tests make.
 */

/** Sign-ups at once: password hashing takes a core each. */
const AT_ONCE = 4;

async function createUser(db: Client, baseURL: string): Promise<Session> {
  const session = await signIn(db, baseURL, "load");
  // Also proves that the server and this script use the same database.
  await db.query(
    "insert into credit_grant (user_id, kind, amount_micros, note) values ($1, 'admin', $2, 'load test')",
    [session.userId, 1_000_000 * 1_000_000],
  );
  return session;
}

export async function signedInUsers(
  baseURL: string,
  count: number,
): Promise<Session[]> {
  const users: Session[] = [];
  let missing = count;
  // Each with a database connection of its own: one runs a query at a time.
  await Promise.all(
    Array.from({ length: Math.min(AT_ONCE, count) }, async () => {
      const db = await database();
      try {
        while (missing > 0) {
          missing--;
          users.push(await createUser(db, baseURL));
        }
      } finally {
        await db.end();
      }
    }),
  );
  return users;
}
