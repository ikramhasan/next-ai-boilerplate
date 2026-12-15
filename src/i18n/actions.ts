"use server";

import { eq } from "drizzle-orm";
import { cookies, headers } from "next/headers";
import { z } from "zod";
import { db } from "@/db/client";
import { user as userTable } from "@/db/schema/auth";
import { appOrigin } from "@/lib/auth/route";
import { getCurrentUser } from "@/lib/auth/session";
import { LOCALES, type Locale } from "./config";
import { localeCookie } from "./cookie";

const localeSchema = z.object({ locale: z.enum(LOCALES) });

/**
 * Switch the interface language: the cookie for this browser, and the
 * account (`user.locale`) when someone is signed in, so the choice follows
 * them to their other devices. Anyone may call it (the sign-in page has a
 * switcher too); it changes nothing but the caller's own preference.
 * The caller reloads or refreshes to see the new language.
 */
export async function setLocale(
  input: unknown,
): Promise<{ ok: true; locale: Locale } | { ok: false }> {
  // Like every action: only the app's own pages may post it.
  if ((await headers()).get("origin") !== appOrigin()) {
    return { ok: false };
  }
  const parsed = localeSchema.safeParse(input);
  if (!parsed.success) {
    return { ok: false };
  }
  const { locale } = parsed.data;
  const current = await getCurrentUser();
  if (current) {
    await db
      .update(userTable)
      .set({ locale })
      .where(eq(userTable.id, current.id));
  }
  const jar = await cookies();
  const cookie = localeCookie(locale);
  jar.set(cookie.name, cookie.value, cookie.options);
  return { ok: true, locale };
}
