import { NextIntlClientProvider } from "next-intl";
import { getLocale } from "next-intl/server";
import type { ReactNode } from "react";
import { adminClientMessages } from "@/i18n/messages";

/**
 * Hands the admin UI its text (`admin`, `usage`). Render it only where the
 * viewer may see admin UI: behind the admin gate, around an admin's chat
 * (usage figures), and in the storyboard.
 * Every other page's browser never receives these messages.
 */
export async function AdminMessagesProvider({
  children,
}: {
  children: ReactNode;
}) {
  const locale = await getLocale();
  return (
    <NextIntlClientProvider
      locale={locale}
      messages={adminClientMessages(locale)}
      timeZone="UTC"
    >
      {children}
    </NextIntlClientProvider>
  );
}
