import { cn } from "cn";
import { CoinsIcon } from "lucide-react";
import { useLocale, useTranslations } from "next-intl";
import type { ComponentProps } from "react";
import { formatCredits } from "@/lib/credits/format";

// Message credits: the quiet figure at the end of an answer's action row
// saying what it used, "0.42 credits". Plain text, not an action: 12px
// muted tabular figures beside a 14px coin, 32px tall and padded like the
// row's icon buttons so it sits on their baseline and dims with them.
// Screen readers hear "This answer used 0.42 credits". The figure comes
// from `formatCredits` in the page's locale (never the browser's, so the
// server and the browser agree).
//
//   <MessageCredits micros={420_000} />

function MessageCredits({
  micros,
  className,
  ...props
}: ComponentProps<"span"> & {
  /** Credits the answer used, in micro-credits. */
  micros: number;
}) {
  const locale = useLocale();
  const t = useTranslations("ui.messageCredits");
  const amount = formatCredits(micros, locale);
  return (
    <span
      data-slot="message-credits"
      className={cn(
        "inline-flex h-8 shrink-0 items-center gap-1.5 px-2 text-xs font-normal whitespace-nowrap text-muted-foreground tabular-nums",
        className,
      )}
      {...props}
    >
      <CoinsIcon aria-hidden="true" className="size-3.5 shrink-0" />
      <span>
        {t.rich("used", {
          amount,
          sr: (chunks) => <span className="sr-only">{chunks}</span>,
        })}
      </span>
    </span>
  );
}

export { MessageCredits };
