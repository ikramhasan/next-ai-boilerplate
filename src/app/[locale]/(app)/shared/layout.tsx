import type { Metadata } from "next";
import { getTranslations } from "next-intl/server";
import { SharedChatsShell } from "@/components/share/shared-chats-shell";

export async function generateMetadata(): Promise<Metadata> {
  const t = await getTranslations("metadata");
  return { title: t("sharedChats") };
}

/** "Shared chats": what others shared with the user, and what they shared. */
export default function SharedChatsLayout({
  children,
}: LayoutProps<"/[locale]/shared">) {
  return <SharedChatsShell>{children}</SharedChatsShell>;
}
