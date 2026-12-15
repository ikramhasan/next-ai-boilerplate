import { useTranslations } from "next-intl";
import { Skeleton } from "@/components/ui/skeleton";
import { SharedChatFrame } from "./shared-chat-frame";

/*
 * A shared chat's page while it loads: the same frame, and shapes only
 * where the title, the byline and the first messages
 * will be. Nothing about the share is known yet (the static shell must
 * not hold any).
 */
export function SharedChatSkeleton() {
  const t = useTranslations("sharing.page");
  return (
    <SharedChatFrame
      actions={<Skeleton className="h-9 w-20 rounded-full md:h-8" />}
    >
      <div aria-busy="true" className="flex flex-col">
        <span className="sr-only">{t("loading")}</span>
        <div className="flex flex-col gap-2 border-b border-separator pt-6 pb-6 sm:pt-10">
          <Skeleton className="my-1 h-6 w-3/4 sm:h-7" />
          <Skeleton className="my-0.5 h-4 w-48" />
        </div>
        <div className="flex flex-col gap-8 pt-6">
          <Skeleton className="ms-auto h-10 w-3/5 rounded-2xl" />
          <div className="flex flex-col gap-2.5 pt-1.5">
            <Skeleton className="h-4 w-11/12" />
            <Skeleton className="h-4 w-10/12" />
            <Skeleton className="h-4 w-7/12" />
          </div>
          <Skeleton className="ms-auto h-10 w-2/5 rounded-2xl" />
          <div className="flex flex-col gap-2.5 pt-1.5">
            <Skeleton className="h-4 w-full" />
            <Skeleton className="h-4 w-9/12" />
          </div>
        </div>
      </div>
    </SharedChatFrame>
  );
}
