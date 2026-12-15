import { useTranslations } from "next-intl";
import type { ReactNode } from "react";
import { AppHeader } from "@/components/app-shell/app-header";

/** The `/shared` page's frame: header bar and title above the list. */
export function SharedWithMePageFrame({ children }: { children: ReactNode }) {
  const t = useTranslations("sharing.withMe");
  return (
    <div className="flex min-h-dvh flex-col">
      <AppHeader title={t("title")} />
      <div className="mx-auto flex w-full max-w-2xl flex-1 flex-col gap-4 px-4 pt-4 pb-[max(3rem,env(safe-area-inset-bottom))] sm:px-6 sm:pt-8">
        <h1 className="text-balance font-semibold text-2xl tracking-tight">
          {t("title")}
        </h1>
        {children}
      </div>
    </div>
  );
}
