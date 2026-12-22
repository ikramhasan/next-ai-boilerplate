import "server-only";
import { createHash } from "node:crypto";

/**
 * The same UUID for the same key, always. The provider keeps one of the
 * events that share an id, so a step that runs twice reports once.
 */
export function eventId(key: string): string {
  const hex = createHash("sha256").update(key).digest("hex");
  const variant = ((Number.parseInt(hex.charAt(16), 16) % 4) + 8).toString(16);
  return [
    hex.slice(0, 8),
    hex.slice(8, 12),
    `8${hex.slice(13, 16)}`,
    `${variant}${hex.slice(17, 20)}`,
    hex.slice(20, 32),
  ].join("-");
}
