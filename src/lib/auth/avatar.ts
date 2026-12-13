import "server-only";
import { AsyncLocalStorage } from "node:async_hooks";
import { eq } from "drizzle-orm";
import { db } from "@/db/client";
import { user } from "@/db/schema/auth";
import { AVATAR_CONTENT_TYPE } from "@/lib/auth/avatar-image";
import {
  avatarsPrefix,
  newAvatarKey,
  type StorageKey,
  storedStorageKey,
} from "@/lib/storage/keys";
import {
  deleteObject,
  deletePrefix,
  getObject,
  putObject,
  type StoredObject,
} from "@/lib/storage/s3";

/*
 * Avatars live in the private bucket under `avatars/<userId>/<uuid>` and are
 * only ever served by `GET /api/avatar`, which streams the signed-in user's
 * own avatar. Every function here takes the user id from the caller's
 * session; there is no way to address another user's avatar.
 */

/** The URL stored in `user.image`; `v` busts caches when it changes. */
function avatarUrl(key: StorageKey): string {
  const version = key.slice(key.lastIndexOf("/") + 1);
  return `/api/avatar?v=${version}`;
}

/**
 * Store an already-processed avatar (see `processAvatar`) as the user's
 * photo and delete the one it replaces.
 */
export async function setUserAvatar(userId: string, webp: Buffer) {
  const key = newAvatarKey(userId);
  await putObject({
    key,
    body: webp,
    contentType: AVATAR_CONTENT_TYPE,
    contentLength: webp.byteLength,
  });
  const previous = await db.transaction(async (tx) => {
    const [row] = await tx
      .select({ avatarKey: user.avatarKey })
      .from(user)
      .where(eq(user.id, userId))
      .for("update");
    if (!row) {
      return undefined;
    }
    await tx
      .update(user)
      .set({ avatarKey: key, image: avatarUrl(key) })
      .where(eq(user.id, userId));
    return row.avatarKey;
  });
  if (previous === undefined) {
    // The user vanished (deleted mid-upload): do not leave the object behind.
    await deleteObject(key);
    return null;
  }
  if (previous) {
    await deleteObject(storedStorageKey(previous)).catch(() => undefined);
  }
  return avatarUrl(key);
}

/** Remove the user's photo. */
export async function removeUserAvatar(userId: string) {
  const [row] = await db
    .select({ avatarKey: user.avatarKey })
    .from(user)
    .where(eq(user.id, userId));
  await db
    .update(user)
    .set({ avatarKey: null, image: null })
    .where(eq(user.id, userId));
  if (row?.avatarKey) {
    await deleteObject(storedStorageKey(row.avatarKey)).catch(() => undefined);
  }
}

/** The user's own avatar object, or null. */
export async function getUserAvatar(
  userId: string,
): Promise<StoredObject | null> {
  const [row] = await db
    .select({ avatarKey: user.avatarKey })
    .from(user)
    .where(eq(user.id, userId));
  if (!row?.avatarKey) {
    return null;
  }
  return getObject(storedStorageKey(row.avatarKey));
}

/** Every stored avatar of the user (account deletion, cleanup). */
export async function deleteAllUserAvatars(userId: string) {
  await deletePrefix(avatarsPrefix(userId));
}

/*
 * Sign-up with a photo: the sign-up route validates and re-encodes the photo
 * in memory, then runs Better Auth's sign-up inside `withPendingAvatar`.
 * Only when Better Auth really creates a user (not for an existing email,
 * which gets an identical response) does the `user.create.after` hook claim
 * the photo and store it under the new id. No anonymous upload endpoint.
 */
const pendingAvatar = new AsyncLocalStorage<{ webp: Buffer | null }>();

export function withPendingAvatar<T>(
  webp: Buffer | null,
  run: () => Promise<T>,
): Promise<T> {
  return pendingAvatar.run({ webp }, run);
}

/** The photo submitted with this sign-up request, at most once. */
export function takePendingAvatar(): Buffer | null {
  const store = pendingAvatar.getStore();
  if (!store?.webp) {
    return null;
  }
  const { webp } = store;
  store.webp = null;
  return webp;
}
