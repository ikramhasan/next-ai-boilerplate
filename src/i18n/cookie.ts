import "server-only";
import { env } from "@/env";
import { LOCALE_COOKIE, LOCALE_COOKIE_MAX_AGE, type Locale } from "./config";

/**
 * The locale cookie, as both `cookies().set` and Better Auth's
 * `ctx.setCookie` take it. Readable by scripts on purpose (the root error
 * page reads it; it holds nothing secret). Read `env` on use: `next build`
 * loads this module without the runtime environment.
 */
export function localeCookie(locale: Locale) {
  return {
    name: LOCALE_COOKIE,
    value: locale,
    options: {
      path: "/",
      maxAge: LOCALE_COOKIE_MAX_AGE,
      sameSite: "lax" as const,
      httpOnly: false,
      secure: env.BETTER_AUTH_URL.startsWith("https:"),
    },
  };
}
