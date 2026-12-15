import { cn } from "cn";
import { InfoIcon } from "lucide-react";
import { useTranslations } from "next-intl";

/**
 * Said next to any cost that leaves out calls whose price was unknown, so
 * the number never reads as complete when it is not.
 */
export function UnpricedNote({
  count,
  className,
}: {
  count: number;
  className?: string;
}) {
  const t = useTranslations("usage.notes");
  return (
    <p
      className={cn(
        "flex items-start gap-1.5 text-xs text-muted-foreground",
        className,
      )}
    >
      <InfoIcon aria-hidden className="mt-px size-3.5 shrink-0" />
      <span>{t("unpriced", { count })}</span>
    </p>
  );
}
