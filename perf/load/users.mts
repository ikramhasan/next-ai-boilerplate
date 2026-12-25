import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import type { Client } from "pg";
import { database, type Session, signIn } from "../../e2e/chat-helpers.mts";

/*
 * Real accounts, one per simulated person: the app allows a user three
 * answers at once and twenty new ones a minute, and the test keeps those
 * limits on. Signing up is slow on purpose (password hashing, a confirmation
 * email), so the sessions are kept for the next run on the same database.
 */

const FILE = "perf/.tmp/load-users.json";
/** Sign-ups at once: password hashing takes a core each. */
const AT_ONCE = 3;

async function stillSignedIn(session: Session): Promise<boolean> {
  const response = await fetch(`${session.baseURL}/api/auth/get-session`, {
    headers: { cookie: session.cookie },
  });
  const body = (await response.json()) as { user?: { id: string } } | null;
  return body?.user?.id === session.userId;
}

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
  const kept: Session[] = existsSync(FILE)
    ? (JSON.parse(readFileSync(FILE, "utf8")) as Session[])
    : [];
  const users: Session[] = [];
  for (const saved of kept) {
    const session = { ...saved, baseURL };
    if (await stillSignedIn(session)) {
      users.push(session);
    }
  }
  // Each with a database connection of its own: one runs a query at a time.
  let missing = count - users.length;
  await Promise.all(
    Array.from({ length: Math.min(AT_ONCE, missing) }, async () => {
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
  mkdirSync("perf/.tmp", { recursive: true });
  // Signed-in sessions of a local test database; perf/.tmp is not in git.
  writeFileSync(FILE, JSON.stringify(users), { mode: 0o600 });
  return users.slice(0, count);
}
