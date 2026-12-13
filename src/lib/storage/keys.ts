/*
 * Object keys are only ever built here, from ids the server trusts (a user
 * id from the session, a fresh UUID), never from anything a client sends.
 *
 * Why: a client-chosen key or filename could reach other users' objects
 * (`attachments/<someone-else>/...`), overwrite an existing object, use `../`
 * or odd Unicode that providers and proxies normalise differently, or collide
 * across uploads. The storage functions accept only the branded `StorageKey`
 * and `StoragePrefix` types below, so a raw string cannot be passed by
 * mistake. Keep the user's original filename in the database and send it back
 * as a download name (`presignGetUrl`'s `filename`), not in the key.
 */

declare const storageKeyBrand: unique symbol;
declare const storagePrefixBrand: unique symbol;

/** A full object key built by this module. */
export type StorageKey = string & { readonly [storageKeyBrand]: true };
/** A key prefix (ends with `/`) built by this module, for bulk deletes. */
export type StoragePrefix = string & { readonly [storagePrefixBrand]: true };

const areas = ["avatars", "attachments"] as const;
type StorageArea = (typeof areas)[number];

// Ids from our own database: UUIDs or Better Auth's alphanumeric ids.
const SAFE_ID = /^[A-Za-z0-9_-]{1,128}$/;
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;

function assertSafeId(id: string): void {
  if (!SAFE_ID.test(id)) {
    throw new Error("Storage key segment must be an id of [A-Za-z0-9_-].");
  }
}

function prefixFor(area: StorageArea, userId: string): StoragePrefix {
  assertSafeId(userId);
  return `${area}/${userId}/` as StoragePrefix;
}

function newKey(area: StorageArea, userId: string): StorageKey {
  return `${prefixFor(area, userId)}${crypto.randomUUID()}` as StorageKey;
}

/** A new, unique key for one of the user's avatar images. */
export const newAvatarKey = (userId: string) => newKey("avatars", userId);
/** A new, unique key for one of the user's chat attachments. */
export const newAttachmentKey = (userId: string) =>
  newKey("attachments", userId);

/** Every avatar of the user, e.g. to clean up after replacing one. */
export const avatarsPrefix = (userId: string) => prefixFor("avatars", userId);
/** Every attachment of the user, e.g. when deleting the account. */
export const attachmentsPrefix = (userId: string) =>
  prefixFor("attachments", userId);

/**
 * Re-brand a key that this module built earlier and the app stored in its
 * own database. Throws if the value does not have the shape of such a key.
 * Never call this on client input.
 */
export function storedStorageKey(value: string): StorageKey {
  const [area, userId, id, ...rest] = value.split("/");
  const valid =
    rest.length === 0 &&
    areas.some((known) => known === area) &&
    userId !== undefined &&
    SAFE_ID.test(userId) &&
    id !== undefined &&
    UUID.test(id);
  if (!valid) {
    throw new Error("Not a storage key built by src/lib/storage/keys.ts.");
  }
  return value as StorageKey;
}
