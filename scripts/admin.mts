/*
 * Grant and revoke admin access. This CLI is the ONLY thing that writes the
 * `admin` table: no route, server action, tool or workflow can (AGENTS.md,
 * "Admin"). Whoever can run it already has the database credentials.
 *
 *   pnpm admin:grant <email>    make an existing account an admin
 *   pnpm admin:revoke <email>   take it back and sign them out everywhere
 *   pnpm admin:list             who has it
 *
 * In the production image (the `migrate` target carries this script):
 *
 *   docker run --rm -e DATABASE_URL=... myapp-migrate \
 *     node scripts/admin.mts grant someone@example.com
 *
 * - Grant needs an account that exists, has a verified email and no active
 *   ban. Admin power also needs two-factor on: the account gets none until
 *   its owner turns it on (`pnpm admin:list` shows who is waiting).
 * - Grant removes the account's passkeys. A passkey opens the admin area, and
 *   one added while the account was an ordinary one needed no two-step code:
 *   the owner adds a new one from `/admin`, under the admin rules.
 * - Every grant and revoke writes an `admin_event` row (actor `cli`) in the
 *   same transaction, and locks the account row like the app's own admin
 *   actions do, so a grant cannot interleave with a ban.
 * - It depends only on `pg` and reads only DATABASE_URL (from the
 *   environment, or `.env.local` when run from a checkout), which is why it
 *   reads `process.env` instead of `src/env.ts`.
 */
import { existsSync } from "node:fs";
import { userInfo } from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";
import pg from "pg";

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");

class CliError extends Error {}

function operator(): string {
  try {
    return `cli:${userInfo().username}`;
  } catch {
    return "cli";
  }
}

type Account = {
  id: string;
  email: string;
  email_verified: boolean;
  two_factor_enabled: boolean | null;
  banned: boolean;
  is_admin: boolean;
};

async function lockAccount(
  client: pg.ClientBase,
  email: string,
): Promise<Account> {
  const { rows } = await client.query<Account>(
    `select u.id, u.email, u.email_verified, u.two_factor_enabled,
       exists (select 1 from user_ban b where b.user_id = u.id
         and (b.expires_at is null or b.expires_at > now())) as banned,
       exists (select 1 from admin a where a.user_id = u.id) as is_admin
     from "user" u
     where u.email = $1
     for update of u`,
    [email.trim().toLowerCase()],
  );
  const account = rows[0];
  if (!account) {
    throw new CliError(`No account with the email ${email}.`);
  }
  return account;
}

async function recordEvent(
  client: pg.ClientBase,
  action: "admin.grant" | "admin.revoke",
  account: Account,
  details: Record<string, unknown>,
) {
  await client.query(
    `insert into admin_event (actor_user_id, actor_label, action, target_user_id, target_email, details)
     values (null, 'cli', $1, $2, $3, $4)`,
    [action, account.id, account.email, JSON.stringify(details)],
  );
}

async function grant(client: pg.ClientBase, email: string) {
  const account = await lockAccount(client, email);
  if (!account.email_verified) {
    throw new CliError(
      `${account.email} has not verified its email. Ask them to confirm it first.`,
    );
  }
  if (account.banned) {
    throw new CliError(`${account.email} is banned. Lift the ban first.`);
  }
  if (account.is_admin) {
    console.info(`${account.email} is already an admin. Nothing changed.`);
    return;
  }
  const grantedBy = operator();
  await client.query(
    "insert into admin (user_id, granted_by) values ($1, $2)",
    [account.id, grantedBy],
  );
  const passkeys = await client.query(
    "delete from passkey where user_id = $1",
    [account.id],
  );
  const passkeysRemoved = passkeys.rowCount ?? 0;
  await recordEvent(client, "admin.grant", account, {
    grantedBy,
    passkeysRemoved,
  });
  console.info(`Granted admin to ${account.email} (${account.id}).`);
  if (passkeysRemoved > 0) {
    console.info(
      `Removed ${passkeysRemoved} passkey(s) added before the grant. They add a new one from /admin.`,
    );
  }
  if (account.two_factor_enabled !== true) {
    console.info(
      "They have no admin power until they turn on two-step verification (Settings > Security).",
    );
  }
}

async function revoke(client: pg.ClientBase, email: string) {
  const account = await lockAccount(client, email);
  if (!account.is_admin) {
    throw new CliError(`${account.email} is not an admin. Nothing changed.`);
  }
  await client.query("delete from admin where user_id = $1", [account.id]);
  const sessions = await client.query(
    "delete from session where user_id = $1",
    [account.id],
  );
  await recordEvent(client, "admin.revoke", account, {
    sessionsRevoked: sessions.rowCount ?? 0,
    revokedBy: operator(),
  });
  console.info(
    `Revoked admin from ${account.email} and signed them out of ${sessions.rowCount ?? 0} session(s).`,
  );
}

async function list(client: pg.ClientBase) {
  const { rows } = await client.query<{
    email: string;
    name: string;
    granted_at: Date;
    granted_by: string;
    email_verified: boolean;
    two_factor_enabled: boolean | null;
    banned: boolean;
  }>(
    `select u.email, u.name, a.granted_at, a.granted_by, u.email_verified,
       u.two_factor_enabled,
       exists (select 1 from user_ban b where b.user_id = u.id
         and (b.expires_at is null or b.expires_at > now())) as banned
     from admin a join "user" u on u.id = a.user_id
     order by a.granted_at`,
  );
  if (rows.length === 0) {
    console.info("No admins. Grant one with: pnpm admin:grant <email>");
    return;
  }
  for (const row of rows) {
    const missing = [
      row.email_verified ? null : "email not verified",
      row.two_factor_enabled === true ? null : "two-step verification off",
      row.banned ? "banned" : null,
    ].filter(Boolean);
    const state =
      missing.length === 0 ? "active" : `no power: ${missing.join(", ")}`;
    console.info(
      `${row.email}\t${row.name}\tgranted ${row.granted_at.toISOString()} by ${row.granted_by}\t${state}`,
    );
  }
}

const USAGE = `Usage:
  node scripts/admin.mts grant <email>
  node scripts/admin.mts revoke <email>
  node scripts/admin.mts list`;

async function main() {
  const [command, email, ...rest] = process.argv.slice(2);
  if (
    !(
      (command === "list" && email === undefined) ||
      ((command === "grant" || command === "revoke") &&
        email &&
        rest.length === 0)
    )
  ) {
    throw new CliError(USAGE);
  }
  // Local runs read .env.local like the app; real variables win over it.
  if (existsSync(path.join(ROOT, ".env.local"))) {
    process.loadEnvFile(path.join(ROOT, ".env.local"));
  }
  const connectionString = process.env.DATABASE_URL;
  if (!connectionString) {
    throw new CliError("DATABASE_URL is not set.");
  }
  const client = new pg.Client({
    connectionString,
    application_name: "admin-cli",
  });
  await client.connect();
  try {
    if (command === "list") {
      await list(client);
      return;
    }
    await client.query("begin");
    try {
      if (command === "grant") {
        await grant(client, email ?? "");
      } else {
        await revoke(client, email ?? "");
      }
      await client.query("commit");
    } catch (error) {
      await client.query("rollback").catch(() => undefined);
      throw error;
    }
  } finally {
    await client.end();
  }
}

main().catch((error: unknown) => {
  if (error instanceof CliError) {
    console.error(error.message);
  } else {
    console.error("[admin] failed:", error);
  }
  process.exit(1);
});
