import { useTranslations } from "next-intl";
import { buttonVariants } from "@/components/ui/button";
import { Link } from "@/i18n/navigation";

/** The app's 404: unknown URLs and every `notFound()` without its own UI. */
export function NotFoundView() {
  const t = useTranslations("common.notFound");
  return (
    <main className="flex flex-1 flex-col items-center justify-center gap-4 px-6 text-center">
      <p className="font-mono text-muted-foreground text-sm">{t("code")}</p>
      <h1 className="font-semibold text-2xl tracking-tight">{t("title")}</h1>
      <p className="max-w-sm text-muted-foreground">{t("description")}</p>
      <Link href="/" className={buttonVariants({ variant: "outline" })}>
        {t("home")}
      </Link>
    </main>
  );
}
