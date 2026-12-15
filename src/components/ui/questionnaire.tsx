"use client";

import { Questionnaire as QuestionnairePrimitive } from "@shadcn/react/questionnaire";
import { cn } from "cn";
import { ArrowRightIcon } from "lucide-react";
import { useLocale, useTranslations } from "next-intl";
import * as React from "react";
import { type Button, buttonVariants } from "@/components/ui/button";
import { intlLocale, type Locale } from "@/i18n/config";

const numberFormats = new Map<Locale, Intl.NumberFormat>();

// The count's digits in the page's language (১/৩ in Bengali).
function numberFormatFor(locale: Locale): Intl.NumberFormat {
  let format = numberFormats.get(locale);
  if (!format) {
    format = new Intl.NumberFormat(intlLocale(locale));
    numberFormats.set(locale, format);
  }
  return format;
}

// Whether the current item must be answered: picks the error's default text.
const QuestionnaireItemRequiredContext = React.createContext(false);

// A quiet question card: a `surface` card (16px radius, shadow-surface, 8px
// padding); a 14px medium question over a muted description;
// option rows (8px radius, `default` at 60% on hover and keyboard focus) led
// by a letter badge (the choice's shortcut; filled when picked) with a muted
// arrow on single-choice rows; and a footer of step dots, a "2/3" count, and
// small Skip (ghost) and Continue (primary) buttons. A new question fades in,
// rising 4px out of a 2px blur over 200ms; the current dot stretches into a
// 20px pill. Letter shortcuts are on by default.
function Questionnaire({
  className,
  shortcuts = "letters",
  ...props
}: React.ComponentProps<typeof QuestionnairePrimitive.Root>) {
  return (
    <QuestionnairePrimitive.Root
      data-slot="questionnaire"
      shortcuts={shortcuts}
      className={cn(
        "flex w-full min-w-0 flex-col rounded-2xl bg-surface p-2 text-surface-foreground shadow-surface",
        className,
      )}
      {...props}
    />
  );
}

// Without children, the progress renders HeroUI's step dots and count. The
// progressbar's `aria-valuetext` ("Question 2 of 3") stays its accessible name.
function QuestionnaireProgress({
  className,
  children,
  render,
  ...props
}: React.ComponentProps<typeof QuestionnairePrimitive.Progress>) {
  const t = useTranslations("ui.questionnaire");
  const format = numberFormatFor(useLocale());
  return (
    <QuestionnairePrimitive.Progress
      data-slot="questionnaire-progress"
      aria-label={t("progressLabel")}
      className={cn(
        "flex min-h-6 w-fit min-w-0 items-center gap-2.5 text-xs text-muted-foreground/60 tabular-nums",
        className,
      )}
      render={
        render ??
        ((renderProps, state) => (
          <div
            {...renderProps}
            aria-valuetext={
              state.total
                ? t("progressValue", {
                    current: state.current,
                    total: state.total,
                  })
                : undefined
            }
          >
            {children === undefined ? (
              <>
                <QuestionnaireSteps
                  current={state.current}
                  total={state.total}
                />
                <span aria-hidden="true">
                  <span className="text-muted-foreground">
                    {format.format(state.current)}
                  </span>
                  /{format.format(state.total)}
                </span>
              </>
            ) : (
              children
            )}
          </div>
        ))
      }
      {...props}
    >
      {children}
    </QuestionnairePrimitive.Progress>
  );
}

function QuestionnaireSteps({
  current,
  total,
}: {
  current: number;
  total: number;
}) {
  if (total < 2) {
    return null;
  }

  return (
    <span aria-hidden="true" className="flex items-center gap-1.5">
      {Array.from({ length: total }, (_, index) => {
        const step = index + 1;
        return (
          <span
            key={step}
            data-current={step === current || undefined}
            data-answered={step < current || undefined}
            className="flex h-6 w-1.5 shrink-0 items-center justify-center [transition:width_200ms_var(--ease-in-out-quart)] before:h-1.5 before:w-full before:rounded-full before:bg-default before:[transition:background-color_150ms_var(--ease-smooth)] data-answered:before:bg-muted-foreground/45 data-current:w-5 data-current:before:bg-muted-foreground motion-reduce:transition-none"
          />
        );
      })}
    </span>
  );
}

function QuestionnaireItem({
  className,
  required = false,
  ...props
}: React.ComponentProps<typeof QuestionnairePrimitive.Item>) {
  return (
    <QuestionnaireItemRequiredContext value={required}>
      <QuestionnairePrimitive.Item
        data-slot="questionnaire-item"
        required={required}
        className={cn(
          "flex min-w-0 flex-col rounded-lg border-0 p-0 outline-none [transition:opacity_200ms_var(--ease-out-quint),translate_200ms_var(--ease-out-quint),filter_200ms_var(--ease-out-quint)] focus-visible:focus-ring starting:translate-y-1 starting:opacity-0 starting:blur-[2px] motion-reduce:[transition:opacity_120ms_linear] motion-reduce:starting:translate-y-0 motion-reduce:starting:blur-none",
          className,
        )}
        {...props}
      />
    </QuestionnaireItemRequiredContext>
  );
}

function QuestionnaireTitle({
  className,
  ...props
}: React.ComponentProps<typeof QuestionnairePrimitive.Title>) {
  return (
    <QuestionnairePrimitive.Title
      data-slot="questionnaire-title"
      className={cn(
        "px-2 pt-1.5 pb-2.5 text-sm font-medium text-pretty text-foreground [&:has(~[data-slot=questionnaire-description])]:pb-0.5",
        className,
      )}
      {...props}
    />
  );
}

function QuestionnaireDescription({
  className,
  ...props
}: React.ComponentProps<typeof QuestionnairePrimitive.Description>) {
  return (
    <QuestionnairePrimitive.Description
      data-slot="questionnaire-description"
      className={cn(
        "px-2 pb-2.5 text-sm text-pretty text-muted-foreground",
        className,
      )}
      {...props}
    />
  );
}

function QuestionnaireChoices({
  className,
  ...props
}: React.ComponentProps<typeof QuestionnairePrimitive.Choices>) {
  return (
    <QuestionnairePrimitive.Choices
      data-slot="questionnaire-choices"
      className={cn(
        "group/questionnaire-choices flex min-w-0 flex-col",
        className,
      )}
      {...props}
    />
  );
}

function QuestionnaireChoice({
  children,
  className,
  indicator,
  ...props
}: React.ComponentProps<typeof QuestionnairePrimitive.Choice> & {
  /** Replaces the letter in the badge (an icon for a free-text row). */
  indicator?: React.ReactNode;
}) {
  return (
    <QuestionnairePrimitive.Choice
      data-slot="questionnaire-choice"
      className={cn(
        "group/questionnaire-choice relative flex cursor-pointer items-center gap-3 rounded-lg px-2 py-2 text-start text-sm no-highlight outline-none select-none [transition:background-color_150ms_var(--ease-smooth)] hover:bg-default/60 has-[[data-slot=questionnaire-choice-input]:focus-visible]:bg-default/60 motion-reduce:transition-none",
        "data-disabled:status-disabled",
        className,
      )}
      {...props}
    >
      <QuestionnairePrimitive.ChoiceInput
        data-slot="questionnaire-choice-input"
        className="peer absolute inset-0 z-10 size-full cursor-pointer opacity-0"
      />
      <span
        aria-hidden="true"
        data-slot="questionnaire-choice-indicator"
        className="pointer-events-none flex size-6 shrink-0 items-center justify-center rounded-md bg-default text-xs leading-none font-medium text-muted-foreground [transition:background-color_150ms_var(--ease-smooth),color_150ms_var(--ease-smooth)] group-data-checked/questionnaire-choice:bg-primary group-data-checked/questionnaire-choice:text-primary-foreground group-data-invalid/questionnaire-choice:outline-1 group-data-invalid/questionnaire-choice:outline-danger group-data-invalid/questionnaire-choice:outline-solid motion-reduce:transition-none [&>svg]:size-3.5"
      >
        {indicator ?? (
          <QuestionnairePrimitive.ChoiceShortcut data-slot="questionnaire-choice-shortcut" />
        )}
      </span>
      <QuestionnairePrimitive.ChoiceLabel
        data-slot="questionnaire-choice-label"
        className="flex min-w-0 flex-1 flex-col gap-0.5 leading-5 text-foreground"
      >
        {children}
      </QuestionnairePrimitive.ChoiceLabel>
      <ArrowRightIcon
        aria-hidden="true"
        data-slot="questionnaire-choice-arrow"
        className="pointer-events-none size-4 shrink-0 text-muted-foreground/70 [transition:color_150ms_var(--ease-smooth)] group-hover/questionnaire-choice:text-foreground group-data-[type=checkbox]/questionnaire-choice:hidden motion-reduce:transition-none"
      />
    </QuestionnairePrimitive.Choice>
  );
}

function QuestionnaireChoiceDescription({
  className,
  ...props
}: React.ComponentProps<"span">) {
  return (
    <span
      data-slot="questionnaire-choice-description"
      className={cn("text-xs leading-4 text-muted-foreground", className)}
      {...props}
    />
  );
}

// HeroUI's secondary Input, used for typed answers on a surface.
function QuestionnaireInput({
  className,
  ...props
}: React.ComponentProps<typeof QuestionnairePrimitive.Input>) {
  return (
    <div
      data-slot="questionnaire-input-wrapper"
      className="group/questionnaire-input relative w-full min-w-0 px-2 pb-2"
    >
      <QuestionnairePrimitive.Input
        data-slot="questionnaire-input"
        className={cn(
          "h-10 w-full min-w-0 rounded-field bg-fill px-3 py-2 text-base text-field-foreground no-highlight outline-none [transition:background-color_150ms_var(--ease-smooth),box-shadow_150ms_var(--ease-out)] placeholder:text-field-placeholder hover:not-focus:bg-fill-hover focus:focus-field-ring disabled:status-disabled aria-invalid:invalid-field-ring motion-reduce:transition-none sm:text-sm md:h-9",
          "selection:bg-primary selection:text-primary-foreground",
          className,
        )}
        {...props}
      />
    </div>
  );
}

function QuestionnaireError({
  className,
  children,
  ...props
}: React.ComponentProps<typeof QuestionnairePrimitive.Error>) {
  const t = useTranslations("ui.questionnaire");
  const required = React.use(QuestionnaireItemRequiredContext);
  return (
    <QuestionnairePrimitive.Error
      data-slot="questionnaire-error"
      className={cn("px-2 pt-1 text-xs text-danger", className)}
      {...props}
    >
      {children ?? (required ? t("errorRequired") : t("errorOptional"))}
    </QuestionnairePrimitive.Error>
  );
}

// The footer row: progress (or Previous) on the start side, Skip and
// Next/Submit at the end.
function QuestionnaireActions({
  className,
  ...props
}: React.ComponentProps<"div">) {
  return (
    <div
      data-slot="questionnaire-actions"
      className={cn(
        "flex min-h-12 w-full min-w-0 items-center justify-end gap-2 p-2 *:data-[slot=questionnaire-progress]:me-auto not-has-data-[slot=questionnaire-progress]:*:data-[slot=questionnaire-previous]:me-auto has-data-[slot=questionnaire-progress]:*:data-[slot=questionnaire-previous]:order-first",
        className,
      )}
      {...props}
    />
  );
}

function QuestionnairePrevious({
  children,
  className,
  size = "sm",
  variant = "ghost",
  ...props
}: React.ComponentProps<typeof QuestionnairePrimitive.Previous> &
  Pick<React.ComponentProps<typeof Button>, "size" | "variant">) {
  const t = useTranslations("ui.questionnaire");
  return (
    <QuestionnairePrimitive.Previous
      data-slot="questionnaire-previous"
      data-size={size}
      data-variant={variant}
      className={cn(buttonVariants({ size, variant }), className)}
      {...props}
    >
      {children ?? t("previous")}
    </QuestionnairePrimitive.Previous>
  );
}

function QuestionnaireSkip({
  children,
  className,
  size = "sm",
  variant = "ghost",
  ...props
}: React.ComponentProps<typeof QuestionnairePrimitive.Skip> &
  Pick<React.ComponentProps<typeof Button>, "size" | "variant">) {
  const t = useTranslations("ui.questionnaire");
  return (
    <QuestionnairePrimitive.Skip
      data-slot="questionnaire-skip"
      data-size={size}
      data-variant={variant}
      className={cn(buttonVariants({ size, variant }), className)}
      {...props}
    >
      {children ?? t("skip")}
    </QuestionnairePrimitive.Skip>
  );
}

function QuestionnaireNext({
  children,
  className,
  size = "sm",
  variant = "default",
  ...props
}: React.ComponentProps<typeof QuestionnairePrimitive.Next> &
  Pick<React.ComponentProps<typeof Button>, "size" | "variant">) {
  const t = useTranslations("ui.questionnaire");
  return (
    <QuestionnairePrimitive.Next
      data-slot="questionnaire-next"
      data-size={size}
      data-variant={variant}
      className={cn(buttonVariants({ size, variant }), className)}
      {...props}
    >
      {children ?? t("next")}
    </QuestionnairePrimitive.Next>
  );
}

function QuestionnaireSubmit({
  children,
  className,
  size = "sm",
  variant = "default",
  ...props
}: React.ComponentProps<typeof QuestionnairePrimitive.Submit> &
  Pick<React.ComponentProps<typeof Button>, "size" | "variant">) {
  const t = useTranslations("ui.questionnaire");
  return (
    <QuestionnairePrimitive.Submit
      data-slot="questionnaire-submit"
      data-size={size}
      data-variant={variant}
      className={cn(buttonVariants({ size, variant }), className)}
      {...props}
    >
      {children ?? t("submit")}
    </QuestionnairePrimitive.Submit>
  );
}

export {
  Questionnaire,
  QuestionnaireActions,
  QuestionnaireChoice,
  QuestionnaireChoiceDescription,
  QuestionnaireChoices,
  QuestionnaireDescription,
  QuestionnaireError,
  QuestionnaireInput,
  QuestionnaireItem,
  QuestionnaireNext,
  QuestionnairePrevious,
  QuestionnaireProgress,
  QuestionnaireSkip,
  QuestionnaireSubmit,
  QuestionnaireTitle,
};
