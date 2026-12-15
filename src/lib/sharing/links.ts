import "server-only";
import { env } from "@/env";

/**
 * The absolute link of a share (`/share/<shareId>`), for the share dialog
 * and the invitation email. Built from BETTER_AUTH_URL only, never from a
 * request's Host, so nobody can get us to mail a link to their own server.
 * Read on use, not on import: `next build` loads this without the runtime
 * environment.
 */
export function shareUrl(shareId: string): string {
  return new URL(
    `/share/${encodeURIComponent(shareId)}`,
    new URL(env.BETTER_AUTH_URL).origin,
  ).toString();
}
