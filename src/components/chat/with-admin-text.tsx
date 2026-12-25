"use client";

import {
  type AbstractIntlMessages,
  NextIntlClientProvider,
  useLocale,
} from "next-intl";
import type { ReactNode } from "react";
import type { AdminMessages } from "@/lib/chat-ui/session-facts";

/**
 * What an admin sees of a chat beyond everyone else (usage figures, run
 * details) is worded with admin text, which only the server sends, and only
 * to admins (`SessionFactsSlot`). Without it: the children as they are.
 */
export function WithAdminText({
  messages,
  children,
}: {
  messages: AdminMessages | null;
  children: ReactNode;
}) {
  const locale = useLocale();
  if (!messages) {
    return children;
  }
  return (
    <NextIntlClientProvider
      locale={locale}
      messages={messages as AbstractIntlMessages}
      timeZone="UTC"
    >
      {children}
    </NextIntlClientProvider>
  );
}
