import { useState } from "react";
import { AssistantMessage } from "@/components/chat/chat-message";
import { MemoryLookupProvider } from "@/components/chat/memory-entry-preview";
import { ReasoningTimesProvider } from "@/components/chat/message-parts";
import type { StoryFile } from "@/components/storyboard/types";
import type { ChatUIMessage } from "@/lib/ai/chat/types";

/*
 * The memory tools in a message: `saveMemory` and `deleteMemory` running,
 * done (one line; opened, the entry and "Manage"), failed, and asking
 * first (the `ask` mode with outside content in the chat). The remove
 * request shows the entry's text as the server has it for the viewer (a
 * fake lookup here), never the model's words for it. Worst cases: a
 * 500-character entry with no spaces, Bengali and emoji.
 */

const TIMES = { times: new Map(), measuring: () => false };

type Part = ChatUIMessage["parts"][number];

const SHORT = "Prefers short answers with bullet points.";
const UNBROKEN = `https://example.com/${"a1b2c3d4e5".repeat(48)}`.slice(0, 500);
const BENGALI =
  "আমি ঢাকায় থাকি এবং বাংলা ও ইংরেজি দুই ভাষাতেই উত্তর পছন্দ করি; ব্যাখ্যা বাংলায় দিলে ভালো 🇧🇩✨";

/** What the fake server knows: ref → text. */
const SAVED: Record<string, string> = {
  k3f9a2: SHORT,
  b7x2m1: BENGALI,
  u9u9u9: UNBROKEN,
};

function message(
  id: string,
  parts: unknown[],
  status: "awaiting-approval" | "completed" | "streaming" = "completed",
): ChatUIMessage {
  return {
    id,
    role: "assistant",
    parts: [{ type: "step-start" }, ...(parts as Part[])],
    metadata: { status, runId: `run-${id}` },
  } as ChatUIMessage;
}

const text = (value: string) => ({ type: "text", text: value, state: "done" });

function save(
  id: string,
  content: string,
  extra: Record<string, unknown> = {},
  replaces?: string,
) {
  return {
    type: "tool-saveMemory",
    toolCallId: `call-save-${id}`,
    state: "output-available",
    input: replaces ? { content, replaces } : { content },
    output: {
      saved: true,
      id: replaces ?? "k3f9a2",
      replaced: Boolean(replaces),
    },
    ...extra,
  };
}

function forget(id: string, ref: string, extra: Record<string, unknown> = {}) {
  return {
    type: "tool-deleteMemory",
    toolCallId: `call-forget-${id}`,
    state: "output-available",
    input: { id: ref },
    output: { deleted: true, id: ref, content: SAVED[ref] ?? SHORT },
    ...extra,
  };
}

const running = (part: Record<string, unknown>) => ({
  ...part,
  state: "input-available",
  output: undefined,
});

const failed = (part: Record<string, unknown>, errorText: string) => ({
  ...part,
  state: "output-error",
  output: undefined,
  errorText,
});

const asking = (part: Record<string, unknown>) => ({
  ...part,
  state: "approval-requested",
  output: undefined,
  approval: { id: `approval-${String(part.toolCallId)}` },
});

const declined = (part: Record<string, unknown>) => ({
  ...part,
  state: "output-denied",
  output: undefined,
  approval: { id: `approval-${String(part.toolCallId)}`, approved: false },
});

const approved = (part: Record<string, unknown>) => ({
  ...part,
  approval: { id: `approval-${String(part.toolCallId)}`, approved: true },
});

/** Answers the forget card's lookup after a short pause, like the server. */
function lookup(ref: string): Promise<string | null> {
  return new Promise((resolve) =>
    setTimeout(() => resolve(SAVED[ref] ?? null), 400),
  );
}

const never = () => new Promise<string | null>(() => undefined);

function Thread({
  messages,
  readOnly = false,
  slowLookup = false,
}: {
  messages: ChatUIMessage[];
  readOnly?: boolean;
  /** The lookup never answers: the card's loading state. */
  slowLookup?: boolean;
}) {
  const [answers, setAnswers] = useState<Record<string, boolean>>({});
  return (
    <MemoryLookupProvider lookup={slowLookup ? never : lookup}>
      <ReasoningTimesProvider times={TIMES}>
        <div className="mx-auto flex w-full max-w-3xl flex-col gap-10">
          {messages.map((item) => (
            <AssistantMessage
              key={item.id}
              message={answered(item, answers[item.id])}
              streaming={item.metadata?.status === "streaming"}
              isLast
              readOnly={readOnly}
              onApproval={(_id, ok) =>
                setAnswers((current) => ({ ...current, [item.id]: ok }))
              }
            />
          ))}
        </div>
      </ReasoningTimesProvider>
    </MemoryLookupProvider>
  );
}

/** The request settles into the answer card once a button is pressed. */
function answered(item: ChatUIMessage, ok: boolean | undefined) {
  if (ok === undefined) {
    return item;
  }
  return {
    ...item,
    parts: item.parts.map((part) =>
      "approval" in part && part.state === "approval-requested"
        ? {
            ...part,
            state: "approval-responded",
            approval: { id: part.approval.id, approved: ok },
          }
        : part,
    ),
  } as ChatUIMessage;
}

const DONE = [
  message("saved", [save("a", SHORT), text("Got it. I'll remember that.")]),
  message("updated", [
    save("b", "Prefers very short answers, no bullet points.", {}, "k3f9a2"),
    text("Updated."),
  ]),
  message("forgot", [forget("c", "k3f9a2"), text("Done.")]),
];

const RUNNING = [
  message("save-running", [running(save("d", SHORT))], "streaming"),
  message("forget-running", [running(forget("e", "k3f9a2"))], "streaming"),
];

const FAILED = [
  message("save-failed", [
    failed(
      save("f", SHORT),
      "Memory is full (100 entries). Delete an entry, or replace one by passing its id as replaces.",
    ),
    text("Your memory is full."),
  ]),
  message("forget-failed", [
    failed(forget("g", "zzzzzz"), 'No saved memory has the id "zzzzzz".'),
    text("That memory was already gone."),
  ]),
];

const ASK_SAVE = message(
  "ask-save",
  [
    text("I read about it; worth keeping for next time."),
    asking(save("h", "Is reading about durable workflows on Postgres.")),
  ],
  "awaiting-approval",
);

const ASK_FORGET = message(
  "ask-forget",
  [asking(forget("i", "k3f9a2"))],
  "awaiting-approval",
);

const ASK_FORGET_GONE = message(
  "ask-forget-gone",
  [asking(forget("j", "q0q0q0"))],
  "awaiting-approval",
);

const ANSWERED = [
  message("save-declined", [
    declined(save("k", "Is reading about durable workflows on Postgres.")),
    text("Understood, I won't save that."),
  ]),
  message("save-approved", [
    approved(save("l", "Is reading about durable workflows on Postgres.")),
    text("Got it. I'll remember that."),
  ]),
  message("forget-approved", [approved(forget("m", "k3f9a2")), text("Done.")]),
  message("forget-declined", [
    declined(forget("n", "k3f9a2")),
    text("Understood, I'll keep it."),
  ]),
];

const WORST = [
  message("worst-save", [save("o", UNBROKEN), text("Saved.")]),
  message("worst-ask", [asking(save("p", BENGALI))], "awaiting-approval"),
  message("worst-forget", [asking(forget("q", "u9u9u9"))], "awaiting-approval"),
  message("worst-forgot", [approved(forget("r", "b7x2m1")), text("Done.")]),
];

export const stories: StoryFile = {
  description: "Saving and removing memories in a message.",
  layout: "padded",
  stories: [
    {
      name: "Saved, updated, removed",
      render: () => <Thread messages={DONE} />,
    },
    {
      name: "Running",
      render: () => <Thread messages={RUNNING} />,
    },
    {
      name: "Failed",
      render: () => <Thread messages={FAILED} />,
    },
    {
      name: "Save asks first",
      render: () => <Thread messages={[ASK_SAVE]} />,
    },
    {
      name: "Remove asks first",
      render: () => <Thread messages={[ASK_FORGET]} />,
    },
    {
      name: "Remove: looking up",
      render: () => <Thread messages={[ASK_FORGET]} slowLookup />,
    },
    {
      name: "Remove: already gone",
      render: () => <Thread messages={[ASK_FORGET_GONE]} />,
    },
    {
      name: "Answered",
      render: () => <Thread messages={ANSWERED} />,
    },
    {
      name: "Read-only",
      render: () => (
        <Thread messages={[...DONE, ASK_FORGET, ...ANSWERED]} readOnly />
      ),
    },
    {
      name: "Worst case",
      render: () => <Thread messages={WORST} />,
    },
  ],
};
