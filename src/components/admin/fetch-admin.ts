"use client";

import { ADMIN_VERIFY_ERROR, ADMIN_VERIFY_PATH } from "@/lib/auth/redirect";

/**
 * `fetch` for the admin routes (`withAdmin`) from an open admin page. When
 * the session's passkey check ran out (a 403 `verify_admin`), the page goes
 * to the check, which brings the admin back here; the answer is then null.
 */
export async function fetchAdmin(url: string): Promise<Response | null> {
  const response = await fetch(url);
  if (response.status === 403) {
    const body: unknown = await response.json().catch(() => null);
    if (
      body !== null &&
      typeof body === "object" &&
      "error" in body &&
      body.error === ADMIN_VERIFY_ERROR
    ) {
      const here = `${window.location.pathname}${window.location.search}`;
      window.location.assign(
        `${ADMIN_VERIFY_PATH}?next=${encodeURIComponent(here)}`,
      );
      return null;
    }
  }
  return response;
}
