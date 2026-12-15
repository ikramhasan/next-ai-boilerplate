import "server-only";
import {
  DEFAULT_LOCALE,
  isLocale,
  type Locale,
  localeOfRequest,
} from "@/i18n/config";
import { forgotPasswordUrl } from "@/lib/auth/links";
import { queueEmail } from "@/lib/email/send";
import { passwordChangedTemplate } from "@/lib/email/templates";

/**
 * The language an email to `user` is written in: the account's saved
 * language (`user.locale`), else the language of the request that caused
 * the email, else the default.
 */
export function emailLocale(user: object, headers?: Headers | null): Locale {
  // Better Auth passes the whole row, the additional `locale` field
  // included, though its callback types leave it out.
  const saved = "locale" in user ? user.locale : undefined;
  if (isLocale(saved)) {
    return saved;
  }
  return headers ? localeOfRequest(headers) : DEFAULT_LOCALE;
}

/** "Your password was changed" security notice. Fire and forget. */
export function notifyPasswordChanged(
  user: { email: string; name: string },
  reason: "changed" | "reset",
  headers?: Headers | null,
) {
  queueEmail(
    user.email,
    passwordChangedTemplate({
      locale: emailLocale(user, headers),
      name: user.name,
      reason,
      changedAt: new Date(),
      recoverUrl: forgotPasswordUrl(),
    }),
  );
}
