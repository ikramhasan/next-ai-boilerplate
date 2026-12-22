import { ChartColumnIcon } from "lucide-react";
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

/** No model calls in the range (or ever). */
export function UsageEmpty({
  days,
}: {
  /** The range's length: "the last 30 days". */
  days: number;
}) {
  const t = useTranslations("usage.empty");
  return (
    <Empty className="rounded-2xl bg-surface-secondary" size="lg">
      <EmptyHeader>
        <EmptyMedia variant="icon">
          <ChartColumnIcon />
        </EmptyMedia>
        <EmptyTitle>{t("title", { days })}</EmptyTitle>
        <EmptyDescription className="max-w-sm text-pretty">
          {t("description")}
        </EmptyDescription>
      </EmptyHeader>
      <EmptyContent>
        <Link href="/" className={buttonVariants({ size: "sm" })}>
          {t("action")}
        </Link>
      </EmptyContent>
    </Empty>
  );
}
