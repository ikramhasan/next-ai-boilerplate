import "server-only";
import { getTranslations } from "next-intl/server";
import { siteConfig } from "@/config/site";

/**
 * Both chat pages' document titles as their server render sets them (the
 * root layout's template), for the chat area to set on a shallow switch.
 */
export async function chatPageTitles(): Promise<{
  newChat: string;
  chat: string;
}> {
  const t = await getTranslations("metadata");
  return {
    newChat: `${t("newChat")} · ${siteConfig.name}`,
    chat: `${t("chat")} · ${siteConfig.name}`,
  };
}
