"use client";

import { cn } from "cn";
import { ChevronDownIcon } from "lucide-react";
import { useLocale } from "next-intl";
import * as React from "react";
import {
  DateLib,
  type DayButton,
  DayPicker,
  getDefaultClassNames,
  type Locale,
  labelDayButton,
} from "react-day-picker";
import { bn, enUS } from "react-day-picker/locale";
import { type Button, buttonVariants } from "@/components/ui/button";
import { type Locale as AppLocale, intlLocale } from "@/i18n/config";

// The page's language, for month and weekday names, the aria labels
// react-day-picker writes, and the digits (Bengali digits in `bn`).
const dayPickerLocales: Record<AppLocale, Locale> = { en: enUS, bn };
const dayPickerNumerals = {
  en: "latn",
  bn: "beng",
} as const satisfies Record<AppLocale, string>;

// HeroUI Calendar: a 252px-wide month of 36px round cells. The heading sits on
// the left with both nav buttons on the right; today is a soft primary circle,
// the selected day a solid one. Cells snap their colors and ease a 95% press
// (250ms). In range mode a soft primary track joins the two solid end caps and
// rounds off at the start and end of each week.
function Calendar({
  className,
  classNames,
  showOutsideDays = true,
  captionLayout = "label",
  buttonVariant = "ghost",
  locale: localeProp,
  numerals,
  formatters,
  labels,
  components,
  ...props
}: React.ComponentProps<typeof DayPicker> & {
  buttonVariant?: React.ComponentProps<typeof Button>["variant"];
}) {
  const appLocale = useLocale();
  // A `locale` prop wins; otherwise the page's language.
  const locale = localeProp ?? dayPickerLocales[appLocale];
  const tag = localeProp ? localeProp.code : intlLocale(appLocale);
  const defaultClassNames = getDefaultClassNames();
  const isRange = props.mode === "range";

  return (
    <DayPicker
      showOutsideDays={showOutsideDays}
      className={cn(
        "group/calendar w-fit [--cell-size:--spacing(9)]",
        className,
      )}
      captionLayout={captionLayout}
      locale={locale}
      numerals={
        numerals ?? (localeProp ? undefined : dayPickerNumerals[appLocale])
      }
      formatters={{
        formatMonthDropdown: (date) =>
          date.toLocaleString(tag, { month: "short" }),
        formatWeekdayName: (date) =>
          date.toLocaleString(tag, { weekday: "short" }),
        ...formatters,
      }}
      labels={{
        // The day as a plain number ("29", not "29th"), as it is shown:
        // speech input finds a button by the words on it.
        labelDayButton: (date, modifiers, options, dateLib) => {
          const { labelDayButton: ofLocale } = locale.labels ?? {};
          const label =
            typeof ofLocale === "function" ? ofLocale : labelDayButton;
          return label(date, modifiers, options, dateLib).replace(
            (dateLib ?? new DateLib(options)).format(date, "PPPP"),
            date.toLocaleDateString(tag, { dateStyle: "full" }),
          );
        },
        ...labels,
      }}
      classNames={{
        root: cn("w-fit", defaultClassNames.root),
        months: cn(
          "relative flex flex-col gap-6 md:flex-row",
          defaultClassNames.months,
        ),
        month: cn(
          "flex w-[calc(var(--cell-size)*7)] flex-col",
          defaultClassNames.month,
        ),
        nav: cn(
          "absolute end-0.5 top-0 flex h-6 items-center",
          defaultClassNames.nav,
        ),
        button_previous: cn(
          buttonVariants({ variant: buttonVariant, size: "icon-xs" }),
          "size-6 rounded-2xl p-0 text-primary-soft-foreground md:size-6 [transition:scale_250ms_var(--ease-out),background-color_100ms_var(--ease-out),box-shadow_100ms_var(--ease-out),opacity_150ms_var(--ease-out)] select-none hover:text-primary-soft-foreground active:scale-95 aria-disabled:status-disabled motion-reduce:transition-none",
          defaultClassNames.button_previous,
        ),
        button_next: cn(
          buttonVariants({ variant: buttonVariant, size: "icon-xs" }),
          "size-6 rounded-2xl p-0 text-primary-soft-foreground md:size-6 [transition:scale_250ms_var(--ease-out),background-color_100ms_var(--ease-out),box-shadow_100ms_var(--ease-out),opacity_150ms_var(--ease-out)] select-none hover:text-primary-soft-foreground active:scale-95 aria-disabled:status-disabled motion-reduce:transition-none",
          defaultClassNames.button_next,
        ),
        month_caption: cn(
          "flex h-6 w-full items-center px-0.5 pe-14 mb-4",
          defaultClassNames.month_caption,
        ),
        dropdowns: cn(
          "flex h-6 items-center gap-1.5 text-sm font-medium",
          defaultClassNames.dropdowns,
        ),
        dropdown_root: cn(
          "relative rounded-lg has-[select:focus-visible]:focus-ring",
          defaultClassNames.dropdown_root,
        ),
        dropdown: cn(
          "absolute inset-0 cursor-pointer bg-overlay opacity-0",
          defaultClassNames.dropdown,
        ),
        caption_label: cn(
          "text-sm font-medium select-none",
          captionLayout === "label"
            ? ""
            : "flex items-center gap-1 rounded-lg [&>svg]:size-3.5 [&>svg]:text-primary-soft-foreground",
          defaultClassNames.caption_label,
        ),
        month_grid: cn("w-full border-collapse", defaultClassNames.month_grid),
        weekdays: cn("flex", defaultClassNames.weekdays),
        weekday: cn(
          "min-w-0 flex-1 truncate pb-2 text-center text-xs font-medium text-muted-foreground select-none",
          defaultClassNames.weekday,
        ),
        weeks: cn("[&>tr:first-child]:mt-1", defaultClassNames.weeks),
        week: cn("flex w-full", defaultClassNames.week),
        week_number_header: cn(
          "w-(--cell-size) pb-2 text-xs font-medium text-muted-foreground select-none",
          defaultClassNames.week_number_header,
        ),
        week_number: cn(
          "text-xs font-medium text-muted-foreground select-none",
          defaultClassNames.week_number,
        ),
        day: cn(
          "group/day relative aspect-square w-full min-w-(--cell-size) flex-1 rounded-3xl p-0 text-center select-none",
          isRange &&
            "my-0.5 data-[selected=true]:not-data-[outside=true]:rounded-none data-[selected=true]:not-data-[outside=true]:bg-primary-soft data-[selected=true]:data-[outside=true]:bg-default/20",
          isRange &&
            (props.showWeekNumber
              ? "[&:nth-child(2)[data-selected=true]]:rounded-s-lg"
              : "[&:first-child[data-selected=true]]:rounded-s-lg"),
          isRange && "[&:last-child[data-selected=true]]:rounded-e-lg",
          defaultClassNames.day,
        ),
        range_start: cn(
          "rounded-s-3xl! not-data-[outside=true]:z-1",
          defaultClassNames.range_start,
        ),
        range_middle: cn(defaultClassNames.range_middle),
        range_end: cn(
          "rounded-e-3xl! not-data-[outside=true]:z-1",
          defaultClassNames.range_end,
        ),
        today: cn(defaultClassNames.today),
        outside: cn(defaultClassNames.outside),
        disabled: cn(defaultClassNames.disabled),
        hidden: cn("invisible", defaultClassNames.hidden),
        ...classNames,
      }}
      components={{
        Root: ({ className, rootRef, ...props }) => {
          return (
            <div
              data-slot="calendar"
              ref={rootRef}
              className={cn(className)}
              {...props}
            />
          );
        },
        Chevron: ({ className, orientation, size: _size, ...props }) => {
          if (orientation === "left" || orientation === "right") {
            return (
              <svg
                aria-hidden="true"
                fill="none"
                viewBox="0 0 16 16"
                className={cn("size-4 rtl:rotate-180", className)}
                {...props}
              >
                <path
                  clipRule="evenodd"
                  fill="currentColor"
                  fillRule="evenodd"
                  d={
                    orientation === "left"
                      ? "M10.53 2.97a.75.75 0 0 1 0 1.06L6.56 8l3.97 3.97a.75.75 0 1 1-1.06 1.06l-4.5-4.5a.75.75 0 0 1 0-1.06l4.5-4.5a.75.75 0 0 1 1.06 0"
                      : "M5.47 2.97a.75.75 0 0 1 1.06 0l4.5 4.5a.75.75 0 0 1 0 1.06l-4.5 4.5a.75.75 0 1 1-1.06-1.06L9.44 8 5.47 4.03a.75.75 0 0 1 0-1.06Z"
                  }
                />
              </svg>
            );
          }

          return (
            <ChevronDownIcon className={cn("size-4", className)} {...props} />
          );
        },
        DayButton: ({ className, ...props }) => (
          <CalendarDayButton
            locale={locale}
            className={cn(
              isRange &&
                "[transition:scale_200ms_var(--ease-out),box-shadow_100ms_var(--ease-out)] active:scale-90",
              className,
            )}
            {...props}
          />
        ),
        WeekNumber: ({ children, ...props }) => {
          return (
            <td {...props}>
              <div className="flex size-(--cell-size) items-center justify-center text-center">
                {children}
              </div>
            </td>
          );
        },
        ...components,
      }}
      {...props}
    />
  );
}

function CalendarDayButton({
  className,
  day,
  modifiers,
  locale,
  ...props
}: React.ComponentProps<typeof DayButton> & { locale?: Partial<Locale> }) {
  const defaultClassNames = getDefaultClassNames();

  const ref = React.useRef<HTMLButtonElement>(null);
  React.useEffect(() => {
    if (modifiers.focused) ref.current?.focus();
  }, [modifiers.focused]);

  return (
    <button
      ref={ref}
      type="button"
      data-slot="calendar-day"
      data-day={day.date.toLocaleDateString(locale?.code)}
      data-selected={modifiers.selected || undefined}
      data-selected-single={
        (modifiers.selected &&
          !modifiers.range_start &&
          !modifiers.range_end &&
          !modifiers.range_middle) ||
        undefined
      }
      data-range-start={modifiers.range_start || undefined}
      data-range-end={modifiers.range_end || undefined}
      data-range-middle={modifiers.range_middle || undefined}
      data-today={modifiers.today || undefined}
      data-outside={modifiers.outside || undefined}
      className={cn(
        "relative flex aspect-square w-full min-w-(--cell-size) transform-gpu flex-col items-center justify-center gap-1 rounded-3xl text-sm leading-none font-medium text-foreground no-highlight outline-none [transition:scale_250ms_var(--ease-out),box-shadow_100ms_var(--ease-out)] select-none focus-visible:focus-ring active:scale-95 motion-reduce:transition-none [&>span]:text-xs [&>span]:opacity-70",
        // Hover and press: neutral fill, unless selected
        "not-data-selected:hover:bg-default not-data-selected:active:bg-default",
        // Today
        "data-today:not-data-selected:not-data-[selected-single]:not-data-range-start:not-data-range-end:hover:bg-primary-soft-hover data-today:not-data-[selected-single]:not-data-range-start:not-data-range-end:bg-primary-soft data-today:not-data-[selected-single]:not-data-range-start:not-data-range-end:text-primary-soft-foreground",
        // Selected day, range caps
        "data-[selected-single]:bg-primary data-[selected-single]:text-primary-foreground data-[selected-single]:active:bg-primary-hover data-range-start:bg-primary data-range-start:text-primary-foreground data-range-start:active:bg-primary-hover data-range-end:bg-primary data-range-end:text-primary-foreground data-range-end:active:bg-primary-hover",
        // Days of the previous and next month
        "data-outside:text-muted-foreground data-outside:opacity-50 data-outside:data-[selected-single]:bg-default data-outside:data-[selected-single]:text-muted-foreground",
        // Disabled and unavailable days
        "disabled:status-disabled not-data-outside:disabled:line-through",
        defaultClassNames.day_button,
        className,
      )}
      {...props}
    />
  );
}

export { Calendar, CalendarDayButton };
