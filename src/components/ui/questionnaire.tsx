"use client";

import { Questionnaire as QuestionnairePrimitive } from "@shadcn/react/questionnaire";
import { cn } from "cn";
import * as React from "react";
import { type Button, buttonVariants } from "@/components/ui/button";

// HeroUI Pro ApprovalCard: a `surface` card (24px radius, shadow-surface, 8px
// padding) with a 16px semibold question, option rows (8px radius, 8px/6px
// padding, `default` at 60% on hover) holding HeroUI's secondary radio or
// checkbox, and a footer of step dots, a "2/3" count, and small Skip (ghost)
// and Continue (primary) buttons. A new question fades in, rising 4px out of a
// 2px blur over 200ms; the current dot stretches into a 20px pill.
function Questionnaire({
  className,
  ...props
}: React.ComponentProps<typeof QuestionnairePrimitive.Root>) {
  return (
    <QuestionnairePrimitive.Root
      data-slot="questionnaire"
      className={cn(
        "flex w-full min-w-0 flex-col gap-1 rounded-3xl bg-surface p-2 text-surface-foreground shadow-surface",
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
  return (
    <QuestionnairePrimitive.Progress
      data-slot="questionnaire-progress"
      className={cn(
        "flex min-h-6 w-fit min-w-0 items-center gap-2.5 text-xs text-muted-foreground/60 tabular-nums",
        className,
      )}
      render={
        render ??
        (children === undefined
          ? (renderProps, state) => (
              <div {...renderProps}>
                <QuestionnaireSteps
                  current={state.current}
                  total={state.total}
                />
                <span aria-hidden="true">
                  <span className="text-muted-foreground">{state.current}</span>
                  /{state.total}
                </span>
              </div>
            )
          : undefined)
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
  ...props
}: React.ComponentProps<typeof QuestionnairePrimitive.Item>) {
  return (
    <QuestionnairePrimitive.Item
      data-slot="questionnaire-item"
      className={cn(
        "flex min-w-0 flex-col gap-1 rounded-2xl border-0 p-0 outline-none [transition:opacity_200ms_var(--ease-out-quint),translate_200ms_var(--ease-out-quint),filter_200ms_var(--ease-out-quint)] focus-visible:focus-ring starting:translate-y-1 starting:opacity-0 starting:blur-[2px] motion-reduce:[transition:opacity_120ms_linear] motion-reduce:starting:translate-y-0 motion-reduce:starting:blur-none",
        className,
      )}
      {...props}
    />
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
        "px-2 pt-2 pb-1 font-heading text-base font-semibold text-pretty text-foreground [&:not(:has(~[data-slot=questionnaire-description]))]:mb-1",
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
        "px-2 pb-1 text-sm text-pretty text-muted-foreground",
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
  ...props
}: React.ComponentProps<typeof QuestionnairePrimitive.Choice>) {
  return (
    <QuestionnairePrimitive.Choice
      data-slot="questionnaire-choice"
      className={cn(
        "group/questionnaire-choice relative flex cursor-pointer items-start gap-3 rounded-lg px-2 py-1.5 text-start text-sm no-highlight outline-none select-none hover:bg-default/60",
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
        className="pointer-events-none relative my-0.5 flex size-4 shrink-0 items-center justify-center overflow-hidden rounded-full bg-default [transition:background-color_200ms_var(--ease-out),scale_100ms_var(--ease-out)] group-active/questionnaire-choice:scale-95 group-data-invalid/questionnaire-choice:outline-1 group-data-invalid/questionnaire-choice:outline-danger group-data-invalid/questionnaire-choice:outline-solid group-data-[type=checkbox]/questionnaire-choice:rounded-md group-data-[type=radio]/questionnaire-choice:group-data-checked/questionnaire-choice:bg-primary peer-focus-visible:focus-ring motion-reduce:transition-none before:pointer-events-none before:absolute before:inset-0 before:hidden before:scale-70 before:rounded-md before:bg-primary before:opacity-0 before:[transition:scale_100ms_linear,opacity_200ms_linear] group-data-[type=checkbox]/questionnaire-choice:before:block group-data-checked/questionnaire-choice:before:scale-100 group-data-checked/questionnaire-choice:before:opacity-100 motion-reduce:before:transition-none"
      >
        <span
          data-slot="questionnaire-choice-indicator-dot"
          className="size-full rounded-full bg-default [transition:scale_200ms_var(--ease-out),background-color_200ms_var(--ease-out)] group-data-[type=checkbox]/questionnaire-choice:hidden group-data-checked/questionnaire-choice:scale-[0.4286] group-data-checked/questionnaire-choice:bg-primary-foreground group-active/questionnaire-choice:group-data-checked/questionnaire-choice:scale-[0.5714] motion-reduce:transition-none"
        />
        <svg
          data-slot="questionnaire-choice-indicator-check"
          aria-hidden="true"
          viewBox="0 0 17 18"
          fill="none"
          stroke="currentColor"
          strokeWidth={2.5}
          strokeLinecap="round"
          strokeLinejoin="round"
          strokeDasharray={22}
          className="relative z-10 hidden size-2.5 text-primary-foreground [stroke-dashoffset:22] [transition:stroke-dashoffset_200ms_var(--ease-out)] group-data-[type=checkbox]/questionnaire-choice:block group-data-checked/questionnaire-choice:[stroke-dashoffset:0] group-data-checked/questionnaire-choice:[transition:stroke-dashoffset_150ms_linear_15ms] motion-reduce:transition-none"
        >
          <polyline points="1 9 7 14 15 4" />
        </svg>
      </span>
      <QuestionnairePrimitive.ChoiceLabel
        data-slot="questionnaire-choice-label"
        className="flex min-w-0 flex-1 flex-col gap-1 leading-5 text-foreground"
      >
        {children}
      </QuestionnairePrimitive.ChoiceLabel>
      <QuestionnairePrimitive.ChoiceShortcut
        data-slot="questionnaire-choice-shortcut"
        className="pointer-events-none ms-auto hidden h-5 min-w-5 shrink-0 items-center justify-center rounded-md bg-default px-1 font-sans text-xs leading-none font-medium text-muted-foreground group-data-[shortcut]/questionnaire-choice:inline-flex"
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
      className="group/questionnaire-input relative w-full min-w-0 px-2 pt-1"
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
  ...props
}: React.ComponentProps<typeof QuestionnairePrimitive.Error>) {
  return (
    <QuestionnairePrimitive.Error
      data-slot="questionnaire-error"
      className={cn("px-2 pt-1 text-xs text-danger", className)}
      {...props}
    />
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
  return (
    <QuestionnairePrimitive.Previous
      data-slot="questionnaire-previous"
      data-size={size}
      data-variant={variant}
      className={cn(buttonVariants({ size, variant }), className)}
      {...props}
    >
      {children ?? "Previous"}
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
  return (
    <QuestionnairePrimitive.Skip
      data-slot="questionnaire-skip"
      data-size={size}
      data-variant={variant}
      className={cn(buttonVariants({ size, variant }), className)}
      {...props}
    >
      {children ?? "Skip"}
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
  return (
    <QuestionnairePrimitive.Next
      data-slot="questionnaire-next"
      data-size={size}
      data-variant={variant}
      className={cn(buttonVariants({ size, variant }), className)}
      {...props}
    >
      {children ?? "Next"}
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
  return (
    <QuestionnairePrimitive.Submit
      data-slot="questionnaire-submit"
      data-size={size}
      data-variant={variant}
      className={cn(buttonVariants({ size, variant }), className)}
      {...props}
    >
      {children ?? "Submit"}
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
