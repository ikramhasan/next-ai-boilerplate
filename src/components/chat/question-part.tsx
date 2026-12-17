"use client";

import { ArrowRightIcon, PencilIcon } from "lucide-react";
import { useTranslations } from "next-intl";
import {
  type FormEvent,
  type MouseEvent,
  useEffect,
  useRef,
  useState,
} from "react";
import {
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
} from "@/components/ui/questionnaire";
import {
  ASK_USER_LIMITS,
  type AskUserAnswer,
  type AskUserOutput,
  type AskUserQuestion,
  askUserInput,
} from "@/lib/ai/tools/schemas";
import { useChatAudience } from "./chat-audience";
import type { ToolPartData } from "./tool-part";
import { ToolRow, WaitingLine } from "./tool-row";

/*
 * An `askUser` call. While the message waits for the answers, the message
 * shows one waiting line and the questionnaire sits in the composer's tray
 * (`QuestionTray`, one question at a time): a question that takes a typed
 * answer ("Something else", or a text question) takes it from the composer
 * itself (`TypedAnswer`). Once answered, or left behind for a new message,
 * it is one row ("Asked you 3 questions") that opens onto each question
 * with its answer. Read by someone else (`readOnly`), questions still
 * waiting say they wait for the user.
 *
 * Questions come from the model: they are only ever rendered as text. The
 * answers sent back are the picked option ids, typed text, or a skip; the
 * server checks them against the stored questions and builds what the model
 * reads (`src/lib/ai/chat/questions.ts`).
 */

function questionsOf(input: unknown): AskUserQuestion[] {
  const parsed = askUserInput.safeParse(input);
  return parsed.success ? parsed.data.questions : [];
}

/*
 * "Something else" is a choice of its own with a text field inside, not a
 * `QuestionnaireInput` beside the choices: an item that mixes the two loops
 * forever in development (StrictMode) inside the primitive. Its value has a
 * ":" so it can never equal an option id (ids are [A-Za-z0-9_-]).
 */
const OTHER = "other:";

const otherFieldName = (question: AskUserQuestion) => `${question.id}:other`;

/** The field holding a question's typed answer, if it counts. */
function typedField(
  question: AskUserQuestion,
  own: HTMLInputElement[],
  checked: HTMLInputElement[],
  controls: HTMLInputElement[],
): HTMLInputElement | undefined {
  if (question.type === "text") {
    return own.find((control) => control.type === "text");
  }
  // "Something else" counts only while it is picked.
  if (!checked.some((control) => control.value === OTHER)) {
    return;
  }
  return controls.find((control) => control.name === otherFieldName(question));
}

/** The form's answers, read from its controls (a skipped item has none). */
function readAnswers(
  form: HTMLFormElement,
  questions: AskUserQuestion[],
): AskUserOutput {
  const controls = Array.from(form.elements).filter(
    (element): element is HTMLInputElement =>
      element instanceof HTMLInputElement && element.name !== "",
  );
  const answers = questions.map((question): AskUserAnswer => {
    const own = controls.filter((control) => control.name === question.id);
    const checked = own.filter(
      (control) =>
        (control.type === "radio" || control.type === "checkbox") &&
        control.checked,
    );
    const options = new Map(
      (question.options ?? []).map((option) => [option.id, option]),
    );
    const selected = checked.flatMap((control) => {
      const option = options.get(control.value);
      return option ? [{ id: option.id, label: option.label }] : [];
    });
    const text =
      typedField(question, own, checked, controls)?.value.trim() ?? "";
    const base = { id: question.id, question: question.question };
    if (selected.length === 0 && text === "") {
      return { ...base, status: "skipped" };
    }
    return {
      ...base,
      status: "answered",
      ...(question.type === "text" ? {} : { selected }),
      ...(text ? { text } : {}),
    };
  });
  return { status: "answered", answers };
}

/** The choice input of the row an element sits in. */
function rowChoice(element: Element): HTMLInputElement | null {
  return (
    element
      .closest("[data-slot=questionnaire-choice]")
      ?.querySelector<HTMLInputElement>(
        "input[type=radio], input[type=checkbox]",
      ) ?? null
  );
}

/** Continue, or send on the last question (the buttons may be hidden). */
function advance(form: HTMLFormElement | null | undefined) {
  form
    ?.querySelector<HTMLButtonElement>(
      "[data-slot=questionnaire-next]:not([hidden]), [data-slot=questionnaire-submit]:not([hidden])",
    )
    ?.click();
}

/*
 * Picking an option of a single-choice question moves on, like pressing
 * Enter. The short pause shows the pick first, and lets the questionnaire
 * record it before it checks the answer.
 */
const PICK_ADVANCE_MS = 150;

function advanceAfterPick(input: HTMLInputElement) {
  const item = input.closest("fieldset");
  window.setTimeout(() => {
    // Only from the question that is still showing (no double moves).
    if (item && !item.hidden && input.checked) {
      advance(input.form);
    }
  }, PICK_ADVANCE_MS);
}

/** Typing an answer picks "Something else"; Enter or the arrow moves on. */
function OtherChoice({
  question,
  hidden = false,
}: {
  question: AskUserQuestion;
  /** In the tray the composer is the field (`answerTyped`). */
  hidden?: boolean;
}) {
  const t = useTranslations("chat.questions");
  const single = question.type === "single";
  return (
    <QuestionnaireChoice
      hidden={hidden}
      value={OTHER}
      indicator={<PencilIcon />}
      onChange={(event) => {
        if (event.currentTarget.checked) {
          event.currentTarget
            .closest("[data-slot=questionnaire-choice]")
            ?.querySelector<HTMLInputElement>("[data-slot=question-other]")
            ?.focus();
        }
      }}
      className="py-1.5 *:data-[slot=questionnaire-choice-arrow]:hidden"
    >
      {/* Names the radio; the field has its own label. */}
      <span className="sr-only">{t("somethingElse")}</span>
      <span className="flex min-w-0 items-center gap-2">
        <input
          type="text"
          data-slot="question-other"
          name={otherFieldName(question)}
          aria-label={t("somethingElse")}
          placeholder={t("somethingElse")}
          autoComplete="off"
          maxLength={ASK_USER_LIMITS.answerChars}
          // Above the choice's full-row input, so it takes the click.
          className="peer/other relative z-20 h-7 w-full min-w-0 bg-transparent text-base text-foreground no-highlight outline-none placeholder:text-muted-foreground sm:text-sm"
          onInput={(event) => {
            const choice = rowChoice(event.currentTarget);
            if (choice && !choice.checked && event.currentTarget.value.trim()) {
              choice.click();
            }
          }}
          onKeyDown={(event) => {
            if (event.key !== "Enter" || event.nativeEvent.isComposing) {
              return;
            }
            event.preventDefault();
            advance(event.currentTarget.form);
          }}
        />
        {single ? (
          <button
            type="button"
            aria-label={t("useThisAnswer")}
            className="relative z-20 -my-1 -me-1.5 flex size-7 shrink-0 cursor-pointer items-center justify-center rounded-md text-muted-foreground no-highlight outline-none [transition:background-color_150ms_var(--ease-smooth),color_150ms_var(--ease-smooth)] peer-placeholder-shown/other:invisible hover:bg-default hover:text-foreground focus-visible:focus-ring motion-reduce:transition-none [&>svg]:size-4"
            onClick={(event) => advance(event.currentTarget.form)}
          >
            <ArrowRightIcon aria-hidden="true" />
          </button>
        ) : null}
      </span>
    </QuestionnaireChoice>
  );
}

function QuestionField({
  question,
  docked,
}: {
  question: AskUserQuestion;
  /** In the tray: typed answers come from the composer. */
  docked: boolean;
}) {
  const t = useTranslations("chat.questions");
  return (
    <QuestionnaireItem
      name={question.id}
      multiple={question.type === "multiple"}
    >
      <QuestionnaireTitle className="wrap-break-word">
        {question.question}
      </QuestionnaireTitle>
      {question.description ? (
        <QuestionnaireDescription className="wrap-break-word">
          {question.description}
        </QuestionnaireDescription>
      ) : null}
      {question.type === "text" ? (
        // In the tray the composer is the field (`answerTyped`).
        <div hidden={docked} className="contents">
          <QuestionnaireInput
            maxLength={ASK_USER_LIMITS.answerChars}
            placeholder={t("typeAnswer")}
            autoComplete="off"
          />
        </div>
      ) : (
        <QuestionnaireChoices>
          {(question.options ?? []).map((option) => (
            <QuestionnaireChoice
              key={option.id}
              value={option.id}
              onClick={
                question.type === "single"
                  ? (event) => {
                      const target = event.target;
                      if (
                        target instanceof HTMLInputElement &&
                        target.type === "radio"
                      ) {
                        advanceAfterPick(target);
                      }
                    }
                  : undefined
              }
            >
              <span className="min-w-0 wrap-break-word">{option.label}</span>
              {option.description ? (
                <QuestionnaireChoiceDescription className="wrap-break-word">
                  {option.description}
                </QuestionnaireChoiceDescription>
              ) : null}
            </QuestionnaireChoice>
          ))}
          {question.allowOther ? (
            <OtherChoice question={question} hidden={docked} />
          ) : null}
        </QuestionnaireChoices>
      )}
      <QuestionnaireError />
    </QuestionnaireItem>
  );
}

/**
 * Where the composer's text goes while the tray holds a question that
 * takes a typed answer: its placeholder, and the answer it gives.
 */
export interface TypedAnswer {
  placeholder: string;
  answer: (text: string) => void;
}

/**
 * Put a typed answer into the shown question's field (hidden in the tray),
 * as if typed there, and move on once the questionnaire has seen it.
 */
function answerTyped(form: HTMLFormElement, text: string) {
  const item = form.querySelector("fieldset:not([hidden])");
  const field =
    item?.querySelector<HTMLInputElement>("[data-slot=question-other]") ??
    item?.querySelector<HTMLInputElement>("input[type=text]");
  if (!field) {
    return;
  }
  // The native setter, so the field's own input handling runs (it picks
  // "Something else" and tells the questionnaire the item is answered).
  Object.getOwnPropertyDescriptor(
    HTMLInputElement.prototype,
    "value",
  )?.set?.call(field, text);
  field.dispatchEvent(new Event("input", { bubbles: true }));
  // The answer came from the composer: typing goes on there.
  const typing = document.activeElement;
  window.setTimeout(() => {
    advance(form);
    window.setTimeout(() => {
      if (typing instanceof HTMLElement && typing.isConnected) {
        typing.focus();
      }
    }, 0);
  }, 0);
}

/** The composer's placeholder for a question that takes a typed answer. */
function typedPlaceholderOf(
  question: AskUserQuestion | undefined,
  t: ReturnType<typeof useTranslations<"chat.questions">>,
): string | null {
  if (question?.type === "text") {
    return t("typeAnswer");
  }
  return question?.allowOther ? t("somethingElse") : null;
}

function QuestionForm({
  questions,
  disabled,
  onSubmit,
  docked = false,
  onTyped,
  takeTyped,
}: {
  questions: AskUserQuestion[];
  disabled: boolean;
  onSubmit: (output: AskUserOutput) => void;
  docked?: boolean;
  /** In the tray: where the composer's text goes for the shown question. */
  onTyped?: (target: TypedAnswer | null) => void;
  /** In the tray: the composer's text, taken (cleared), if any. */
  takeTyped?: () => string | null;
}) {
  const t = useTranslations("chat.questions");
  const tActions = useTranslations("common.actions");
  const [active, setActive] = useState(questions[0]?.id);
  const formRef = useRef<HTMLFormElement>(null);
  const shown = questions.find((question) => question.id === active);
  const typedPlaceholder = typedPlaceholderOf(shown, t);
  useEffect(() => {
    if (!(onTyped && shown && typedPlaceholder) || disabled) {
      onTyped?.(null);
      return;
    }
    onTyped({
      placeholder: typedPlaceholder,
      answer: (text) => {
        if (formRef.current) {
          answerTyped(formRef.current, text);
        }
      },
    });
    return () => onTyped(null);
  }, [onTyped, shown, typedPlaceholder, disabled]);
  // A pick moves a single-choice question on, so it needs no button.
  const picksAdvance =
    questions.find((question) => question.id === active)?.type === "single";
  // Continue (or Send) with text in the composer answers with that text,
  // like pressing send there.
  function takeComposerText(event: MouseEvent<HTMLFormElement>) {
    // Only the user's own click (`advance` clicks the button itself).
    if (!event.nativeEvent.isTrusted) {
      return;
    }
    const button =
      event.target instanceof Element
        ? event.target.closest<HTMLButtonElement>(
            "[data-slot=questionnaire-next], [data-slot=questionnaire-submit]",
          )
        : null;
    if (!(button && typedPlaceholder && takeTyped) || button.disabled) {
      return;
    }
    const text = takeTyped();
    if (text) {
      event.preventDefault();
      event.stopPropagation();
      answerTyped(event.currentTarget, text);
    }
  }
  function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!disabled) {
      onSubmit(readAnswers(event.currentTarget, questions));
    }
  }
  return (
    <Questionnaire
      ref={formRef}
      className={
        docked
          ? "max-h-[50dvh] overflow-y-auto bg-transparent p-1 shadow-none!"
          : "max-w-120"
      }
      aria-label={t("formLabel")}
      data-slot="question-form"
      onItemChange={setActive}
      onClickCapture={docked ? takeComposerText : undefined}
      onSubmit={submit}
    >
      {questions.map((question) => (
        <QuestionField key={question.id} question={question} docked={docked} />
      ))}
      <QuestionnaireActions className="min-h-10 py-1">
        {questions.length > 1 ? <QuestionnaireProgress /> : null}
        <QuestionnairePrevious disabled={disabled}>
          {tActions("back")}
        </QuestionnairePrevious>
        <QuestionnaireSkip disabled={disabled} />
        <QuestionnaireNext
          disabled={disabled}
          className={picksAdvance ? "hidden" : undefined}
        >
          {tActions("continue")}
        </QuestionnaireNext>
        <QuestionnaireSubmit
          disabled={disabled}
          className={picksAdvance ? "hidden" : undefined}
        >
          {t("sendAnswers")}
        </QuestionnaireSubmit>
      </QuestionnaireActions>
    </Questionnaire>
  );
}

function answerText(answer: AskUserAnswer | undefined): string | null {
  if (!answer || answer.status === "skipped") {
    return null;
  }
  return [
    ...(answer.selected ?? []).map((option) => option.label),
    ...(answer.text ? [answer.text] : []),
  ].join(", ");
}

function outputOf(part: ToolPartData): AskUserOutput | null {
  const output = part.output as AskUserOutput | undefined;
  return output && Array.isArray(output.answers) ? output : null;
}

/** Whether the questions of `part` wait for the user's answers now. */
export function questionsWaiting(part: ToolPartData): boolean {
  return part.state === "input-available" && questionsOf(part.input).length > 0;
}

export function QuestionPart({
  part,
  waiting,
  streaming = false,
  readOnly = false,
}: {
  part: ToolPartData;
  /** The message is waiting for these answers (the chat's latest turn). */
  waiting: boolean;
  /** The message is being written: the questions are about to wait. */
  streaming?: boolean;
  /** Someone else's chat: waiting questions are shown, never answerable. */
  readOnly?: boolean;
}) {
  const t = useTranslations("chat.questions");
  const tReadOnly = useTranslations("chat.readOnly");
  const questions = questionsOf(part.input);
  const audience = useChatAudience();

  if (part.state === "input-streaming" || questions.length === 0) {
    return (
      <ToolRow
        tool="askUser"
        state="running"
        label={t("writing")}
        live={audience === "owner" && part.state === "input-streaming"}
      />
    );
  }

  if (part.state === "input-available" && (waiting || streaming)) {
    return (
      <WaitingLine
        tool="askUser"
        label={readOnly ? tReadOnly("awaitingAnswers") : t("waiting")}
      />
    );
  }

  const output = part.state === "output-available" ? outputOf(part) : null;
  const answers = output?.status === "answered" ? output.answers : null;
  let label = t("notAnsweredLabel");
  if (answers) {
    label = readOnly
      ? tReadOnly("asked", { count: questions.length })
      : t("asked", { count: questions.length });
  }
  return (
    <ToolRow tool="askUser" state="done" label={label}>
      <dl className="flex min-w-0 flex-col gap-2">
        {questions.map((question) => {
          const text = answers
            ? answerText(answers.find((answer) => answer.id === question.id))
            : null;
          return (
            <div key={question.id} className="flex min-w-0 flex-col">
              <dt className="text-pretty wrap-break-word">
                {question.question}
              </dt>
              <dd
                className={
                  text === null
                    ? "text-muted-foreground/70"
                    : "whitespace-pre-wrap text-pretty wrap-break-word text-foreground"
                }
              >
                {text ?? (answers ? t("skipped") : t("notAnswered"))}
              </dd>
            </div>
          );
        })}
      </dl>
    </ToolRow>
  );
}

/** The questionnaire in the composer's tray (the owner's latest turn). */
export function QuestionTray({
  part,
  disabled,
  onAnswer,
  onTyped,
  takeTyped,
}: {
  part: ToolPartData;
  disabled: boolean;
  onAnswer: (toolCallId: string, output: AskUserOutput) => void;
  onTyped: (target: TypedAnswer | null) => void;
  takeTyped: () => string | null;
}) {
  const questions = questionsOf(part.input);
  return (
    <QuestionForm
      // A new call is a new questionnaire, from its first question.
      key={part.toolCallId}
      questions={questions}
      disabled={disabled}
      docked
      onTyped={onTyped}
      takeTyped={takeTyped}
      onSubmit={(output) => onAnswer(part.toolCallId, output)}
    />
  );
}
