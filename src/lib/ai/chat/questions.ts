import { z } from "zod";
import {
  ASK_USER_LIMITS,
  ASK_USER_TOOL,
  type AskUserAnswer,
  type AskUserOutput,
  type AskUserQuestion,
  askUserInput,
} from "@/lib/ai/tools/schemas";
import { storableText } from "@/lib/storable-text";
import type { Applied } from "./approvals";
import type { ChatUIMessage } from "./types";

/*
 * The user's answers to `askUser` calls. Pure and client-safe.
 *
 * The browser sends the assistant message back with its question parts
 * answered (`addToolOutput`). Only the answers are read from it: which
 * options were picked, the typed text, or a skip, per question id. The
 * questions themselves, and the output the model sees, come from the stored
 * message, so a client cannot change what was asked or invent an option.
 */

const PART_TYPE = `tool-${ASK_USER_TOOL}`;

/** What the server reads from one answered question part. */
const answeredPart = z.object({
  type: z.literal(PART_TYPE),
  toolCallId: z.string().min(1).max(200),
  state: z.literal("output-available"),
  output: z.object({
    answers: z
      .array(
        z.object({
          id: z.string().max(ASK_USER_LIMITS.idChars),
          status: z.enum(["answered", "skipped"]),
          selected: z
            .array(z.object({ id: z.string().max(ASK_USER_LIMITS.idChars) }))
            .max(ASK_USER_LIMITS.options)
            .optional(),
          text: z.string().max(ASK_USER_LIMITS.answerChars).optional(),
        }),
      )
      .max(ASK_USER_LIMITS.questions),
  }),
});

export interface QuestionAnswer {
  id: string;
  status: "answered" | "skipped";
  /** Option ids. */
  selected: string[];
  /** Trimmed typed text, or "" for none. */
  text: string;
}

export interface QuestionAnswers {
  toolCallId: string;
  answers: QuestionAnswer[];
}

/** The answered question parts of a message the client sent. */
export function readQuestionAnswers(
  parts: readonly unknown[],
): QuestionAnswers[] {
  const out: QuestionAnswers[] = [];
  for (const part of parts) {
    const parsed = answeredPart.safeParse(part);
    if (parsed.success) {
      out.push({
        toolCallId: parsed.data.toolCallId,
        answers: parsed.data.output.answers.map((answer) => ({
          id: answer.id,
          status: answer.status,
          selected: answer.selected?.map((option) => option.id) ?? [],
          text: storableText(answer.text ?? "").trim(),
        })),
      });
    }
  }
  return out;
}

/** The options an answer picks, or null if one was not offered or repeats. */
function pickedOptions(
  question: AskUserQuestion,
  selected: readonly string[],
): { id: string; label: string }[] | null {
  if (new Set(selected).size !== selected.length) {
    return null;
  }
  const options = new Map(
    (question.options ?? []).map((option) => [option.id, option]),
  );
  const picked: { id: string; label: string }[] = [];
  for (const id of selected) {
    const option = options.get(id);
    if (!option) {
      return null;
    }
    picked.push({ id: option.id, label: option.label });
  }
  return picked;
}

/** Whether `picked` options and a typed answer fit the question's type. */
function fitsType(
  question: AskUserQuestion,
  picked: number,
  typed: boolean,
): boolean {
  if (question.type === "text") {
    return typed && picked === 0;
  }
  if (typed && !question.allowOther) {
    return false;
  }
  const count = picked + (typed ? 1 : 0);
  return question.type === "single" ? count === 1 : count >= 1;
}

/** The answer the model reads for one question, or null if it does not fit. */
function answerFor(
  question: AskUserQuestion,
  answer: QuestionAnswer | undefined,
): AskUserAnswer | null {
  if (!answer) {
    return null;
  }
  const base = { id: question.id, question: question.question };
  if (answer.status === "skipped") {
    return answer.selected.length === 0 && answer.text === ""
      ? { ...base, status: "skipped" }
      : null;
  }
  const picked = pickedOptions(question, answer.selected);
  const typed = answer.text !== "";
  if (!(picked && fitsType(question, picked.length, typed))) {
    return null;
  }
  return {
    ...base,
    status: "answered",
    ...(question.type === "text" ? {} : { selected: picked }),
    ...(typed ? { text: answer.text } : {}),
  };
}

/** The output for a call, or null unless every question is answered fittingly. */
export function questionOutput(
  input: unknown,
  answers: readonly QuestionAnswer[],
): AskUserOutput | null {
  const parsed = askUserInput.safeParse(input);
  if (!parsed.success) {
    return null;
  }
  const byId = new Map(answers.map((answer) => [answer.id, answer]));
  if (byId.size !== answers.length) {
    return null;
  }
  const questions = parsed.data.questions;
  if (
    answers.length !== questions.length ||
    answers.some((answer) => !questions.some((q) => q.id === answer.id))
  ) {
    return null;
  }
  const out: AskUserAnswer[] = [];
  for (const question of questions) {
    const answer = answerFor(question, byId.get(question.id));
    if (!answer) {
      return null;
    }
    out.push(answer);
  }
  return { status: "answered", answers: out };
}

/** The output the model reads for questions the user moved on from. */
export const DISMISSED_OUTPUT: AskUserOutput = {
  status: "dismissed",
  answers: [],
};

/** Whether a stored part is a question still waiting for its answers. */
export function isPendingQuestion(part: unknown): boolean {
  const loose = part as { type?: string; state?: string };
  return loose.type === PART_TYPE && loose.state === "input-available";
}

/**
 * The stored message with the answers applied, or null when an answer
 * names no question part of the message or does not fit its question.
 * Answers to questions answered in an earlier run are ignored (the client
 * sends the whole message back).
 */
export function applyQuestionAnswers(
  stored: ChatUIMessage,
  calls: readonly QuestionAnswers[],
): Applied | null {
  const byCall = new Map(calls.map((call) => [call.toolCallId, call]));
  const known = new Set<string>();
  let answered = 0;
  let pending = 0;
  let invalid = false;
  const parts = stored.parts.map((part) => {
    const loose = part as {
      type: string;
      toolCallId?: string;
      input?: unknown;
    };
    if (loose.type !== PART_TYPE || typeof loose.toolCallId !== "string") {
      return part;
    }
    known.add(loose.toolCallId);
    if (!isPendingQuestion(part)) {
      return part;
    }
    const call = byCall.get(loose.toolCallId);
    if (!call) {
      pending++;
      return part;
    }
    const output = questionOutput(loose.input, call.answers);
    if (!output) {
      invalid = true;
      return part;
    }
    answered++;
    return {
      ...part,
      state: "output-available",
      output,
    } as ChatUIMessage["parts"][number];
  });
  if (invalid || calls.some((call) => !known.has(call.toolCallId))) {
    return null;
  }
  return { message: { ...stored, parts }, answered, pending };
}
