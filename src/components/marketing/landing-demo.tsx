import {
  CheckIcon,
  FileTextIcon,
  GlobeIcon,
  type LucideIcon,
} from "lucide-react";
import { useTranslations } from "next-intl";

const ROWS = ["first", "second", "third"] as const;

function Chip({
  icon: Icon,
  children,
}: {
  icon: LucideIcon;
  children: string;
}) {
  return (
    <span className="inline-flex items-center gap-1.5 text-muted-foreground text-sm">
      <Icon className="size-4 shrink-0" strokeWidth={1.75} aria-hidden="true" />
      <span className="min-w-0 truncate">{children}</span>
    </span>
  );
}

/**
 * One finished answer, drawn in HTML: it follows the theme and language,
 * and there is no image to wait for.
 */
export function LandingDemo() {
  const t = useTranslations("marketing.home.demo");
  return (
    <figure
      aria-label={t("label")}
      className="mx-auto flex w-full max-w-2xl flex-col gap-6 rounded-3xl bg-surface p-5 text-left shadow-surface sm:p-8"
    >
      <div className="flex max-w-[85%] flex-col items-end gap-2 self-end">
        <Chip icon={FileTextIcon}>{t("file")}</Chip>
        <p className="text-pretty rounded-2xl rounded-br-md bg-default px-4 py-2.5">
          {t("question")}
        </p>
      </div>
      <div className="flex flex-col gap-4">
        <Chip icon={CheckIcon}>{t("activity")}</Chip>
        <p className="text-pretty leading-relaxed">{t("answer")}</p>
        <table className="w-full text-sm">
          <thead>
            <tr className="border-separator-tertiary border-b text-left text-muted-foreground">
              <th scope="col" className="py-2 font-medium">
                {t("supplier")}
              </th>
              <th scope="col" className="py-2 text-right font-medium">
                {t("price")}
              </th>
              <th scope="col" className="py-2 text-right font-medium">
                {t("delivery")}
              </th>
            </tr>
          </thead>
          <tbody className="tabular-nums">
            {ROWS.map((row, index) => (
              <tr
                key={row}
                className={`border-separator-tertiary border-b last:border-0 ${index === 0 ? "font-medium" : "text-muted-foreground"}`}
              >
                <td className="py-2.5">{t(`rows.${row}.name`)}</td>
                <td className="py-2.5 text-right">{t(`rows.${row}.price`)}</td>
                <td className="py-2.5 text-right">
                  {t(`rows.${row}.delivery`)}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
        <Chip icon={GlobeIcon}>{t("sources")}</Chip>
      </div>
    </figure>
  );
}
