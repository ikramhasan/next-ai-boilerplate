import { MessageSquareOffIcon } from "lucide-react";
import { useTranslations } from "next-intl";
import { buttonVariants } from "@/components/ui/button";
import {
  Empty,
  EmptyContent,
  EmptyDescription,
  EmptyHeader,
  EmptyMedia,
  EmptyTitle,
} from "@/components/ui/empty";
import { Link } from "@/i18n/navigation";
import { SharedChatFrame } from "./shared-chat-frame";

/*
 * A shared chat a signed-in viewer may not see, or that does not exist:
 * the same words either way, so the page never says which. It names the
 * account they are signed in as (the usual reason: the chat was shared
 * with another address), and nothing about the chat.
 */
export function SharedChatUnavailable({
  email,
  emailVerified,
}: {
  email: string;
  emailVerified: boolean;
}) {
  const t = useTranslations("sharing.unavailable");
  return (
    <SharedChatFrame>
      <div className="flex flex-1 items-center justify-center py-16">
        <Empty size="lg" className="max-w-md">
          <EmptyHeader>
            <EmptyMedia variant="icon">
              <MessageSquareOffIcon />
            </EmptyMedia>
            <EmptyTitle>
              <h1>{t("title")}</h1>
            </EmptyTitle>
            <EmptyDescription className="text-pretty">
              {t.rich("description", {
                email,
                address: (chunks) => (
                  <span className="font-medium wrap-anywhere text-foreground">
                    {chunks}
                  </span>
                ),
              })}
            </EmptyDescription>
            {emailVerified ? null : (
              <EmptyDescription className="text-pretty">
                {t("unverified")}
              </EmptyDescription>
            )}
          </EmptyHeader>
          <EmptyContent>
            <Link href="/" className={buttonVariants()}>
              {t("action")}
            </Link>
          </EmptyContent>
        </Empty>
      </div>
    </SharedChatFrame>
  );
}
