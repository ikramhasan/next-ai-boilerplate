import { passkeyClient } from "@better-auth/passkey/client";
import {
  lastLoginMethodClient,
  twoFactorClient,
} from "better-auth/client/plugins";
import { createAuthClient } from "better-auth/react";
import { LAST_LOGIN_METHOD_COOKIE } from "@/lib/auth/config";

/**
 * Better Auth's browser client. Calls go to same-origin `/api/auth/*`, where
 * every Better Auth protection (origin checks, captcha, rate limits) runs.
 * Client Components only; server code uses `@/lib/auth/session`.
 */
export const authClient = createAuthClient({
  basePath: "/api/auth",
  plugins: [
    twoFactorClient(),
    passkeyClient(),
    lastLoginMethodClient({ cookieName: LAST_LOGIN_METHOD_COOKIE }),
  ],
});
