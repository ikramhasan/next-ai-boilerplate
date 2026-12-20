import { MessageSquareOffIcon } from "lucide-react";
import { useTranslations } from "next-intl";
import { AppHeader } from "@/components/app-shell/app-header";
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

/** A missing chat, or someone else's (the two look the same). */
export function ChatNotFound() {
  const t = useTranslations("common.chatNotFound");
  return (
    <div className="flex min-h-dvh flex-col">
      <AppHeader title={null} />
      <div className="flex flex-1 items-center justify-center px-4 pb-16">
        <Empty size="lg">
          <EmptyHeader>
            <EmptyMedia variant="icon">
              <MessageSquareOffIcon />
            </EmptyMedia>
            <EmptyTitle>
              <h1>{t("title")}</h1>
            </EmptyTitle>
            <EmptyDescription>{t("description")}</EmptyDescription>
          </EmptyHeader>
          <EmptyContent>
            <Link href="/" className={buttonVariants()}>
              {t("action")}
            </Link>
          </EmptyContent>
        </Empty>
      </div>
    </div>
  );
}
