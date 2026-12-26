import "server-only";
import { type AccountStatus, getBackend } from "./backend";
import type { ConnectedAccount } from "./composio-schemas";
import type { LinkOwner } from "./link-owner";

/*
 * A user's connected accounts at Composio. The Composio user id is always
 * our `user.id`.
 *
 * Composio authorises the project, not the user: our key can read and
 * delete anyone's account. So every account we act on must be both listed
 * for `user_ids=[userId]` and carry `user_id === userId` itself (a shared
 * account can be listed for a user it does not belong to), and no function
 * here takes an account id to delete from a caller.
 */

export interface UserConnection {
  id: string;
  toolkitSlug: string;
  status: string;
  /** ISO time. */
  createdAt: string;
}

/** The user's own accounts, Composio's filter and ours both applied. */
export async function ownAccounts(
  userId: string,
  filter?: {
    toolkits?: readonly string[];
    statuses?: readonly AccountStatus[];
  },
): Promise<ConnectedAccount[]> {
  const accounts = await getBackend().listAccounts(userId, filter);
  return accounts.filter((account) => account.user_id === userId);
}

/** Every account of the user, any status, newest first as Composio lists. */
export async function listUserConnections(
  userId: string,
): Promise<UserConnection[]> {
  return (await ownAccounts(userId)).map((account) => ({
    id: account.id,
    toolkitSlug: account.toolkit.slug,
    status: account.status,
    createdAt: account.created_at,
  }));
}

/**
 * Whether `connectedAccountId` is the user's (the callback page checks the
 * id Composio put in the redirect, which anyone can edit).
 */
export async function userOwnsAccount(
  userId: string,
  connectedAccountId: string,
): Promise<boolean> {
  if (!connectedAccountId) {
    return false;
  }
  const accounts = await ownAccounts(userId);
  return accounts.some((account) => account.id === connectedAccountId);
}

/**
 * Delete every account the user has for the toolkit (any status, so a
 * half-finished connection goes too). Returns how many were deleted.
 */
export async function disconnectToolkit(
  userId: string,
  toolkitSlug: string,
): Promise<number> {
  const accounts = await ownAccounts(userId, { toolkits: [toolkitSlug] });
  return deleteAccounts(
    accounts.filter((account) => account.toolkit.slug === toolkitSlug),
  );
}

/**
 * Delete all of a user's accounts at Composio. Called after the user
 * deleted their account here, so their app credentials do not outlive it.
 */
export async function deleteAllUserConnections(
  userId: string,
): Promise<number> {
  return deleteAccounts(await ownAccounts(userId));
}

/** Composio's clock and ours, compared. */
const CLOCK_SKEW_MS = 60_000;

/**
 * Take back a connection made through `owner`'s link by someone else (the
 * callback opened in another account's browser, or signed out): the app
 * behind it is that person's, not the link's owner's. Only one the link
 * itself made (created since), so the owner's working connections stay.
 */
export async function removeForeignAccount(
  owner: LinkOwner,
  toolkitSlug: string,
  connectedAccountId: string,
): Promise<number> {
  const accounts = await ownAccounts(owner.userId, {
    toolkits: [toolkitSlug],
  });
  return deleteAccounts(
    accounts.filter(
      (account) =>
        account.id === connectedAccountId &&
        account.toolkit.slug === toolkitSlug &&
        Date.parse(account.created_at) >=
          owner.mintedAt.getTime() - CLOCK_SKEW_MS,
    ),
  );
}

async function deleteAccounts(accounts: ConnectedAccount[]): Promise<number> {
  const backend = getBackend();
  for (const account of accounts) {
    await backend.deleteAccount(account.id);
  }
  return accounts.length;
}
