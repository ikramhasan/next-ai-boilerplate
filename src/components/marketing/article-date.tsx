import type { IsoDate } from "@/content/blog/posts";
import { intlLocale, type Locale } from "@/i18n/config";

export function formatIsoDate(date: IsoDate, locale: Locale): string {
  return new Intl.DateTimeFormat(intlLocale(locale), {
    dateStyle: "medium",
    timeZone: "UTC",
  }).format(new Date(`${date}T00:00:00Z`));
}

export function ArticleDate({
  date,
  locale,
  className,
}: {
  date: IsoDate;
  locale: Locale;
  className?: string;
}) {
  return (
    <time dateTime={date} className={className}>
      {formatIsoDate(date, locale)}
    </time>
  );
}
