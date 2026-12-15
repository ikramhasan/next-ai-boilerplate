import { cn } from "cn";
import { UnplugIcon } from "lucide-react";
import { useTranslations } from "next-intl";

/**
 * Said next to any cost that includes model calls cut off (stop button,
 * crash) before the provider reported their usage. They were billed; their
 * input is counted when it was known, their output never is, so the real
 * figure is somewhat higher. Anthropic's usage report is the source of
 * truth for billing (docs/deployment.md).
 */
export function InterruptedNote({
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
      <UnplugIcon aria-hidden className="mt-px size-3.5 shrink-0" />
      <span>{t("interrupted", { count })}</span>
    </p>
  );
}
