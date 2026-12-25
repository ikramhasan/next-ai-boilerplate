import "server-only";
import {
  createCipheriv,
  createDecipheriv,
  hkdfSync,
  randomBytes,
} from "node:crypto";
import { env } from "@/env";

/*
 * Secrets of users' MCP servers at rest: AES-256-GCM under a key derived
 * from `BETTER_AUTH_SECRET` for this purpose alone. `owner` (the row and
 * the field) is authenticated with it, so a sealed value copied onto
 * another row does not open. After the secret changes nothing opens: the
 * user signs in or types the value again.
 */

const VERSION = "v1";
const IV_BYTES = 12;
const TAG_BYTES = 16;

function key(): Buffer {
  return Buffer.from(
    hkdfSync("sha256", env.BETTER_AUTH_SECRET, "", "mcp-server-secrets", 32),
  );
}

export function seal(value: unknown, owner: string): string {
  const iv = randomBytes(IV_BYTES);
  const cipher = createCipheriv("aes-256-gcm", key(), iv);
  cipher.setAAD(Buffer.from(owner));
  const body = Buffer.concat([
    cipher.update(JSON.stringify(value), "utf8"),
    cipher.final(),
  ]);
  return `${VERSION}.${Buffer.concat([iv, cipher.getAuthTag(), body]).toString("base64url")}`;
}

/** The value, or null when it was not sealed for `owner` with our key. */
export function unseal<T>(sealed: string | null, owner: string): T | null {
  if (!sealed?.startsWith(`${VERSION}.`)) {
    return null;
  }
  try {
    const bytes = Buffer.from(sealed.slice(VERSION.length + 1), "base64url");
    const decipher = createDecipheriv(
      "aes-256-gcm",
      key(),
      bytes.subarray(0, IV_BYTES),
      { authTagLength: TAG_BYTES },
    );
    decipher.setAAD(Buffer.from(owner));
    decipher.setAuthTag(bytes.subarray(IV_BYTES, IV_BYTES + TAG_BYTES));
    const text = Buffer.concat([
      decipher.update(bytes.subarray(IV_BYTES + TAG_BYTES)),
      decipher.final(),
    ]).toString("utf8");
    return JSON.parse(text) as T;
  } catch {
    return null;
  }
}
