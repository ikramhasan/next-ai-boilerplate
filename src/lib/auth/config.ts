/*
 * Auth constants shared by the server config and the browser forms. No
 * secrets: safe to import anywhere.
 */

/** NIST 800-63B: length, a breach check, and no composition rules. */
export const PASSWORD_RULES = { min: 10, max: 128 } as const;

/** Readable by the sign-in page to show "Last used". Not a secret. */
export const LAST_LOGIN_METHOD_COOKIE = "app.last_used_login_method";

/** Where anonymous visitors to signed-in pages are sent. */
export const SIGN_IN_PATH = "/sign-in";
