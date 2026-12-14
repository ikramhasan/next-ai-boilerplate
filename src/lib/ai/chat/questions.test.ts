import { describe, expect, it } from "vitest";
import type { AskUserInput } from "@/lib/ai/tools/schemas";
import { askUserInput } from "@/lib/ai/tools/schemas";
import {
  applyQuestionAnswers,
  type QuestionAnswer,
  questionOutput,
  readQuestionAnswers,
} from "./questions";
import type { ChatUIMessage } from "./types";

const INPUT: AskUserInput = {
  questions: [
    {
      id: "audience",
      question: "Who is it for?",
      type: "single",
      options: [
        { id: "devs", label: "Developers" },
        { id: "designers", label: "Designers" },
      ],
      allowOther: true,
    },
    {
      id: "formats",
      question: "Which formats?",
      type: "multiple",
      options: [
        { id: "pdf", label: "PDF" },
        { id: "html", label: "HTML" },
        { id: "md", label: "Markdown" },
      ],
    },
    { id: "deadline", question: "When is it due?", type: "text" },
  ],
};

const answered = (
  id: string,
  selected: string[] = [],
  text = "",
): QuestionAnswer => ({ id, status: "answered", selected, text });
const skipped = (id: string): QuestionAnswer => ({
  id,
  status: "skipped",
  selected: [],
  text: "",
});

const VALID = [
  answered("audience", ["devs"]),
  answered("formats", ["pdf", "md"]),
  answered("deadline", [], "Friday"),
];

describe("askUserInput", () => {
  it("accepts the example and refuses malformed calls", () => {
    expect(askUserInput.safeParse(INPUT).success).toBe(true);
    const [first, second] = INPUT.questions;
    if (!(first && second)) {
      throw new Error("fixture");
    }
    // A choice question without options, a text question with options.
    expect(
      askUserInput.safeParse({
        questions: [{ ...first, options: undefined }],
      }).success,
    ).toBe(false);
    expect(
      askUserInput.safeParse({
        questions: [{ ...second, type: "text" }],
      }).success,
    ).toBe(false);
    // Duplicate question ids, duplicate option ids.
    expect(askUserInput.safeParse({ questions: [first, first] }).success).toBe(
      false,
    );
    expect(
      askUserInput.safeParse({
        questions: [
          {
            ...first,
            options: [
              { id: "a", label: "A" },
              { id: "a", label: "B" },
            ],
          },
        ],
      }).success,
    ).toBe(false);
  });
});

describe("questionOutput", () => {
  it("builds the output from the stored questions and options", () => {
    expect(questionOutput(INPUT, VALID)).toEqual({
      status: "answered",
      answers: [
        {
          id: "audience",
          question: "Who is it for?",
          status: "answered",
          selected: [{ id: "devs", label: "Developers" }],
        },
        {
          id: "formats",
          question: "Which formats?",
          status: "answered",
          selected: [
            { id: "pdf", label: "PDF" },
            { id: "md", label: "Markdown" },
          ],
        },
        {
          id: "deadline",
          question: "When is it due?",
          status: "answered",
          text: "Friday",
        },
      ],
    });
  });

  it("takes a typed Other answer only where it is offered", () => {
    const other = questionOutput(INPUT, [
      answered("audience", [], "Product managers"),
      skipped("formats"),
      skipped("deadline"),
    ]);
    expect(other?.answers[0]).toMatchObject({
      selected: [],
      text: "Product managers",
    });
    expect(
      questionOutput(INPUT, [
        answered("audience", ["devs"]),
        answered("formats", [], "Word"),
        skipped("deadline"),
      ]),
    ).toBeNull();
  });

  it("accepts skips", () => {
    expect(
      questionOutput(INPUT, [
        skipped("audience"),
        skipped("formats"),
        skipped("deadline"),
      ])?.answers.map((answer) => answer.status),
    ).toEqual(["skipped", "skipped", "skipped"]);
  });

  it.each<[string, QuestionAnswer[]]>([
    [
      "an option that was not offered",
      [
        answered("audience", ["admins"]),
        VALID[1],
        VALID[2],
      ] as QuestionAnswer[],
    ],
    [
      "two answers to a single-choice question",
      [
        answered("audience", ["devs", "designers"]),
        VALID[1],
        VALID[2],
      ] as QuestionAnswer[],
    ],
    [
      "an option and Other on a single-choice question",
      [
        answered("audience", ["devs"], "PMs"),
        VALID[1],
        VALID[2],
      ] as QuestionAnswer[],
    ],
    [
      "the same option twice",
      [
        VALID[0],
        answered("formats", ["pdf", "pdf"]),
        VALID[2],
      ] as QuestionAnswer[],
    ],
    [
      "an empty answer",
      [VALID[0], answered("formats"), VALID[2]] as QuestionAnswer[],
    ],
    [
      "options on a text question",
      [VALID[0], VALID[1], answered("deadline", ["pdf"])] as QuestionAnswer[],
    ],
    [
      "a skip that carries an answer",
      [
        VALID[0],
        VALID[1],
        { ...skipped("deadline"), text: "Friday" },
      ] as QuestionAnswer[],
    ],
    ["a missing question", VALID.slice(0, 2)],
    ["an unknown question", [...VALID, answered("extra", [], "x")]],
    [
      "a question answered twice",
      [VALID[0], VALID[0], VALID[1]] as QuestionAnswer[],
    ],
  ])("refuses %s", (_, answers) => {
    expect(questionOutput(INPUT, answers)).toBeNull();
  });

  it("refuses stored input that is not a valid call", () => {
    expect(questionOutput({ questions: [] }, [])).toBeNull();
  });
});

const PENDING = {
  type: "tool-askUser",
  toolCallId: "q1",
  state: "input-available",
  input: INPUT,
};

const stored = {
  id: "m1",
  role: "assistant",
  parts: [{ type: "text", text: "A few questions first." }, PENDING],
} as unknown as ChatUIMessage;

/** The question part as the browser sends it after `addToolOutput`. */
function clientPart(answers: QuestionAnswer[], toolCallId = "q1") {
  return {
    ...PENDING,
    toolCallId,
    state: "output-available",
    output: {
      status: "answered",
      // The client's labels and question text are ignored.
      answers: answers.map((answer) => ({
        ...answer,
        question: "anything",
        selected: answer.selected.map((id) => ({ id, label: "forged" })),
      })),
    },
  };
}

describe("readQuestionAnswers", () => {
  it("reads only answered question parts", () => {
    expect(
      readQuestionAnswers([
        { type: "text", text: "hi" },
        PENDING,
        clientPart(VALID),
        { ...clientPart(VALID), type: "tool-getCurrentTime" },
      ]),
    ).toEqual([{ toolCallId: "q1", answers: VALID }]);
  });
});

describe("applyQuestionAnswers", () => {
  it("answers the stored question with the server's output", () => {
    const applied = applyQuestionAnswers(
      stored,
      readQuestionAnswers([clientPart(VALID)]),
    );
    expect(applied).toMatchObject({ answered: 1, pending: 0 });
    const part = applied?.message.parts[1] as unknown as {
      state: string;
      input: unknown;
      output: { answers: { selected?: { label: string }[] }[] };
    };
    expect(part.state).toBe("output-available");
    expect(part.input).toEqual(INPUT);
    expect(part.output.answers[0]?.selected).toEqual([
      { id: "devs", label: "Developers" },
    ]);
  });

  it("counts unanswered questions as pending", () => {
    expect(applyQuestionAnswers(stored, [])).toMatchObject({
      answered: 0,
      pending: 1,
    });
  });

  it("refuses answers to unknown calls or that do not fit", () => {
    expect(
      applyQuestionAnswers(
        stored,
        readQuestionAnswers([clientPart(VALID, "other")]),
      ),
    ).toBeNull();
    expect(
      applyQuestionAnswers(
        stored,
        readQuestionAnswers([clientPart(VALID.slice(1))]),
      ),
    ).toBeNull();
  });

  it("ignores questions answered in an earlier run", () => {
    const earlier = {
      ...stored,
      parts: [
        { ...PENDING, toolCallId: "q0", state: "output-available" },
        PENDING,
      ],
    } as unknown as ChatUIMessage;
    expect(
      applyQuestionAnswers(
        earlier,
        readQuestionAnswers([clientPart(VALID, "q0"), clientPart(VALID)]),
      ),
    ).toMatchObject({ answered: 1, pending: 0 });
  });
});
