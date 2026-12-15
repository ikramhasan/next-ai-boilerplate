"use client";

import {
  ArrowRightIcon,
  MessageCircleQuestionIcon,
  PencilIcon,
} from "lucide-react";
import { useTranslations } from "next-intl";
import { type FormEvent, useState } from "react";
import {
  ChatTool,
  ChatToolStatusIcon,
  ChatToolTrigger,
} from "@/components/ui/chat-tool";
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
import { AnswerCard } from "./answer-card";
import { useChatAudience } from "./chat-audience";
import type { ToolPartData } from "./tool-part";

/*
 * An `askUser` call in an assistant message. While the message waits for
 * the answers it is the questionnaire itself, one question at a time; once
 * answered (or left behind for a new message) it becomes a plain card of
 * each question with its answer. Read by someone else (`readOnly`), a
 * questionnaire still waiting is that card, saying it waits for the user.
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
function OtherChoice({ question }: { question: AskUserQuestion }) {
  const t = useTranslations("chat.questions");
  const single = question.type === "single";
  return (
    <QuestionnaireChoice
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

function QuestionField({ question }: { question: AskUserQuestion }) {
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
        <QuestionnaireInput
          maxLength={ASK_USER_LIMITS.answerChars}
          placeholder={t("typeAnswer")}
          autoComplete="off"
        />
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
          {question.allowOther ? <OtherChoice question={question} /> : null}
        </QuestionnaireChoices>
      )}
      <QuestionnaireError />
    </QuestionnaireItem>
  );
}

function QuestionForm({
  questions,
  disabled,
  onSubmit,
}: {
  questions: AskUserQuestion[];
  disabled: boolean;
  onSubmit: (output: AskUserOutput) => void;
}) {
  const t = useTranslations("chat.questions");
  const tActions = useTranslations("common.actions");
  const [active, setActive] = useState(questions[0]?.id);
  // A pick moves a single-choice question on, so it needs no button.
  const picksAdvance =
    questions.find((question) => question.id === active)?.type === "single";
  function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!disabled) {
      onSubmit(readAnswers(event.currentTarget, questions));
    }
  }
  return (
    <Questionnaire
      className="max-w-120"
      aria-label={t("formLabel")}
      data-slot="question-form"
      onItemChange={setActive}
      onSubmit={submit}
    >
      {questions.map((question) => (
        <QuestionField key={question.id} question={question} />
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

/**
 * The settled questions with their answers ("Skipped", "Not answered").
 * Read by someone else (`readOnly`) it speaks of "the user", and `pending`
 * questions say they still wait for the user's answers.
 */
function QuestionList({
  questions,
  answers,
  readOnly = false,
  pending = false,
}: {
  questions: AskUserQuestion[];
  answers: AskUserAnswer[] | null;
  readOnly?: boolean;
  /** Still waiting for the user (read by someone else). */
  pending?: boolean;
}) {
  const t = useTranslations("chat.questions");
  const tReadOnly = useTranslations("chat.readOnly");
  let label = answers ? t("yourAnswers") : t("notAnsweredLabel");
  let unanswered = t("notAnswered");
  if (readOnly && answers) {
    label = tReadOnly("userAnswers");
  }
  if (pending) {
    label = tReadOnly("questionsWaiting");
    unanswered = tReadOnly("awaitingAnswers");
  }
  return (
    <AnswerCard
      tool="askUser"
      label={label}
      items={questions.map((question) => {
        const text = answers
          ? answerText(answers.find((answer) => answer.id === question.id))
          : null;
        return {
          key: question.id,
          question: question.question,
          answer: text ?? (answers ? t("skipped") : unanswered),
          muted: text === null,
        };
      })}
    />
  );
}

function outputOf(part: ToolPartData): AskUserOutput | null {
  const output = part.output as AskUserOutput | undefined;
  return output && Array.isArray(output.answers) ? output : null;
}

export function QuestionPart({
  part,
  waiting,
  disabled = false,
  onAnswer,
  readOnly = false,
}: {
  part: ToolPartData;
  /** The message is waiting for these answers (the chat's latest turn). */
  waiting: boolean;
  /** No answers while another request is in flight. */
  disabled?: boolean;
  onAnswer?: (toolCallId: string, output: AskUserOutput) => void;
  /** Someone else's chat: waiting questions are shown, never answerable. */
  readOnly?: boolean;
}) {
  const t = useTranslations("chat.questions");
  const questions = questionsOf(part.input);
  const audience = useChatAudience();

  if (part.state === "input-streaming" || questions.length === 0) {
    return (
      <ChatTool
        state="input-streaming"
        active={audience === "shared" ? false : undefined}
        data-tool="askUser"
        className="max-w-xl"
      >
        <ChatToolTrigger>
          <ChatToolStatusIcon>
            <MessageCircleQuestionIcon />
          </ChatToolStatusIcon>
          <span className="min-w-0 truncate">{t("writing")}</span>
        </ChatToolTrigger>
      </ChatTool>
    );
  }

  const pending = part.state === "input-available" && waiting;
  if (pending && readOnly) {
    return (
      <QuestionList questions={questions} answers={null} readOnly pending />
    );
  }

  if (pending && onAnswer) {
    return (
      <QuestionForm
        questions={questions}
        disabled={disabled}
        onSubmit={(output) => onAnswer(part.toolCallId, output)}
      />
    );
  }

  const output = part.state === "output-available" ? outputOf(part) : null;
  return (
    <QuestionList
      questions={questions}
      answers={output?.status === "answered" ? output.answers : null}
      readOnly={readOnly}
    />
  );
}
