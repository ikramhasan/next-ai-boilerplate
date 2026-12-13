import "server-only";
import { forgotPasswordUrl } from "@/lib/auth/links";
import { queueEmail } from "@/lib/email/send";
import { passwordChangedTemplate } from "@/lib/email/templates";

function formatWhen(date: Date): string {
  return `${date.toLocaleString("en-GB", {
    dateStyle: "medium",
    timeStyle: "short",
    timeZone: "UTC",
  })} UTC`;
}

/** "Your password was changed" security notice. Fire and forget. */
export function notifyPasswordChanged(
  user: { email: string; name: string },
  reason: "changed" | "reset",
) {
  queueEmail(
    user.email,
    passwordChangedTemplate({
      name: user.name,
      reason,
      when: formatWhen(new Date()),
      recoverUrl: forgotPasswordUrl(),
    }),
  );
}
