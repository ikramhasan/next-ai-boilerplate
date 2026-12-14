import { cn } from "cn";
import { InfoIcon } from "lucide-react";
import { plural } from "./usage-format";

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
  return (
    <p
      className={cn(
        "flex items-start gap-1.5 text-xs text-muted-foreground",
        className,
      )}
    >
      <InfoIcon aria-hidden className="mt-px size-3.5 shrink-0" />
      <span>
        Excludes {plural(count, "call", "calls")} with no known price.
      </span>
    </p>
  );
}
